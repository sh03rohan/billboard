"""Supabase refuses UPDATE and DELETE without a WHERE clause for everything that
comes through its API (the safeupdate extension), also inside functions. A plain
PostgreSQL server does not, so the SQL tests cannot notice it: this check does.
Only the last definition of each function counts. Usage: check_where.py FILES..."""
import re
import sys


def top_level(sql: str) -> str:
    """The statement without anything in parentheses."""
    out, depth = [], 0
    for c in sql:
        depth += c == '('
        if depth == 0:
            out.append(c)
        depth -= c == ')'
    return ''.join(out)


def statements(body: str):
    """Every UPDATE / DELETE, up to its own end (; or the bracket closing it)."""
    for m in re.finditer(r'(?<![\w.])(?:update\s+(?:only\s+)?[\w."]+(?:\s+(?:as\s+)?(?!set\b)\w+)?\s+set|delete\s+from)\b', body, re.I):
        depth, i = 0, m.start()
        while i < len(body) and not (body[i] == ';' and depth == 0):
            depth += (body[i] == '(') - (body[i] == ')')
            if depth < 0:
                break
            i += 1
        yield m.start(), body[m.start():i]


latest = {}
for path in sys.argv[1:]:
    text = open(path, encoding='utf-8').read()
    text = re.sub(r"--[^\n]*|'(?:[^']|'')*'", lambda m: re.sub(r'[^\n]', ' ', m[0]), text)
    for m in re.finditer(r'create or replace function\s+([\w.]+)\s*\(.*?\$\$(.*?)\$\$', text, re.S | re.I):
        latest[m[1]] = (path, text[: m.start(2)].count('\n') + 1, m[2])

bad = checked = 0
for name, (path, line, body) in latest.items():
    for at, sql in statements(body):
        checked += 1
        if not re.search(r'\bwhere\b', top_level(sql), re.I):
            bad += 1
            print(f'ERROR: {path}:{line + body[:at].count(chr(10))} {name}: no WHERE: {" ".join(sql.split())[:90]}')
print(f'WHERE CHECK {"FAILED" if bad else "PASSED"} ({checked} statements in {len(latest)} functions)')
sys.exit(bool(bad))
