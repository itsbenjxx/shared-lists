import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const dir = join(__dirname, 'migrations');
const sql = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(dir, f), 'utf8'))
  .join('\n')
  .toLowerCase();

const TABLES = ['profiles', 'lists', 'list_members', 'list_items'];

describe('supabase migration', () => {
  it.each(TABLES)('creates %s', (t) => {
    expect(sql).toMatch(new RegExp(String.raw`create table public\.${t}\b`));
  });

  it.each(TABLES)('enables RLS on %s', (t) => {
    expect(sql).toMatch(new RegExp(String.raw`alter table public\.${t} enable row level security`));
  });

  it.each(TABLES)('defines at least one policy on %s', (t) => {
    expect(sql).toMatch(new RegExp(String.raw`create policy [^;]*on public\.${t}\b`));
  });

  it.each(TABLES)('has an updated_at trigger on %s', (t) => {
    expect(sql).toMatch(
      new RegExp(
        String.raw`create trigger [a-z_]+\s+before update on public\.${t}[^;]*set_updated_at`,
      ),
    );
  });

  it.each(['lists', 'list_members', 'list_items'])('supports soft delete on %s', (t) => {
    const block = sql.match(new RegExp(String.raw`create table public\.${t}\b[^;]*;`));
    expect(block?.[0]).toContain('deleted_at');
  });

  it('constrains member roles to owner/editor/viewer', () => {
    expect(sql).toMatch(
      /role\s+text[^,]*check\s*\(\s*role in \('owner',\s*'editor',\s*'viewer'\)\s*\)/,
    );
  });

  it('never disables RLS and never uses permissive always-true policies', () => {
    expect(sql).not.toMatch(/disable row level security/);
    expect(sql).not.toMatch(/using\s*\(\s*true\s*\)/);
    expect(sql).not.toMatch(/with check\s*\(\s*true\s*\)/);
  });

  it('has no DELETE policies (soft delete only, hard delete fails closed)', () => {
    expect(sql).not.toMatch(/create policy [^;]*for delete/);
    expect(sql).not.toMatch(/for all/);
  });

  it('pins search_path on every security definer function', () => {
    const fns = sql.match(/create (or replace )?function [\s\S]*?\$\$;/g) ?? [];
    const definers = fns.filter((f) => f.includes('security definer'));
    expect(definers.length).toBeGreaterThan(0);
    for (const f of definers) expect(f).toContain("set search_path = ''");
  });

  it('restricts the invite RPC to authenticated users', () => {
    expect(sql).toMatch(/revoke all on function public\.add_member_by_email[^;]*from public/);
    expect(sql).toMatch(
      /grant execute on function public\.add_member_by_email[^;]*to authenticated/,
    );
  });
});

describe('invitation resync (migration invite_resync)', () => {
  const fn =
    [
      ...sql.matchAll(/create or replace function public\.add_member_by_email[\s\S]*?\$\$;/g),
    ].pop()?.[0] ?? '';

  it.each(['lists', 'list_members', 'list_items', 'profiles'])(
    'bumps updated_at on %s so a newly invited member pulls pre-existing rows',
    (t) => {
      expect(fn).toMatch(new RegExp(String.raw`update public\.${t}\s+set updated_at = now\(\)`));
    },
  );

  it('keeps the owner-only guard and the generic error', () => {
    expect(fn).toContain("is distinct from 'owner'");
    expect(fn).toContain("raise exception 'invite_failed'");
    expect(fn).toContain("set search_path = ''");
  });
});

// Supabase projects no longer grant API roles access to new tables automatically: without
// explicit GRANTs every request fails with 403 before RLS is even evaluated.
describe('table privileges (migration table_privileges)', () => {
  const grants = [...sql.matchAll(/grant\s[^;]*;/g)].map((m) => m[0]);
  const grantsOn = (table: string) => grants.filter((g) => g.includes(`public.${table}`));

  it.each(TABLES)('resets all default privileges on %s for anon and authenticated', (t) => {
    expect(sql).toMatch(
      new RegExp(String.raw`revoke all on [^;]*public\.${t}\b[^;]* from anon, authenticated`),
    );
  });

  it.each(TABLES)('lets authenticated read %s', (t) => {
    expect(grantsOn(t).some((g) => /grant select on /.test(g) && /to authenticated/.test(g))).toBe(
      true,
    );
  });

  it('never grants anything to anon on the public tables', () => {
    expect(grants.filter((g) => /\bto\b[^;]*\banon\b/.test(g))).toEqual([]);
  });

  it('never grants TRUNCATE, REFERENCES or TRIGGER (TRUNCATE bypasses RLS)', () => {
    expect(grants.filter((g) => /\b(truncate|references|trigger|delete)\b/.test(g))).toEqual([]);
  });

  it('keeps list_members insert-less for clients (invitations go through the RPC)', () => {
    expect(grantsOn('list_members').filter((g) => /grant insert/.test(g))).toEqual([]);
  });

  it('only lets users edit their display_name on profiles (email drives invitations)', () => {
    const updates = grantsOn('profiles').filter((g) => /grant update/.test(g));
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(
      /grant update \(display_name\) on public\.profiles to authenticated/,
    );
  });

  it('uses column-level update grants only, so keys and ownership cannot be rewritten', () => {
    for (const t of ['lists', 'list_members', 'list_items', 'profiles']) {
      for (const g of grantsOn(t).filter((x) => /grant update/.test(x))) {
        expect(g).toMatch(/grant update \([a-z_, ]+\) on /);
      }
    }
  });
});
