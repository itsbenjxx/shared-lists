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

describe('invitation resync (migration 0003)', () => {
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
