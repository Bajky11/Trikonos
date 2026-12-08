"""One-shot connector that reads the old MariaDB/Adminer dump (sql/trikonos.sql,
from the pre-rewrite PHP shop) and seeds the new catalog lookup tables from it:
categories, colors, cuts, product types and the garment variant combinations
that were actually offered.

The legacy `products` table has no normalized colour/size tables - every
colour and size is a `Y`/`N` flag column (e.g. `gender_male_color_white_01`,
`gender_male_color_137_00_A_lb` - the latter being a Malfini supplier style +
colour code, see https://shop.malfini.com). This command unions every flag
that was ever `Y` across all legacy products into a starter catalog; it does
not try to reproduce which exact legacy product offered which combination.

Colours and product types are imported with is_active=False (and
product type price=0) because colour hex values are best-effort approximations
of the Malfini Pantone references and product type prices were never tracked
in the legacy schema - review and activate them in the admin before they
affect the storefront.

Re-running is safe: every write goes through update_or_create/get_or_create
keyed on the unique lookup fields.
"""
import re
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from catalog.models import Category, Color, Cut, GarmentVariant, ProductType
from orders.models.choices import Size

DEFAULT_DUMP_PATH = settings.BASE_DIR / 'sql' / 'trikonos.sql'

CUT_NAMES = {'male': 'Pánské', 'female': 'Dámské', 'children': 'Dětské'}
UNISEX_CUT = 'Unisex'

# Standard Malfini colour code -> (Czech name, best-effort hex). Codes and
# names come from Malfini's official "Overview of colours" chart
# (shop.malfini.com/file/pdf/pdf/barevniceEN.pdf); hex values are eyeballed
# from the chart's Pantone TCX swatches, not sampled - verify before trusting.
MALFINI_COLORS = {
    '00': ('Bílá', '#FFFFFF'), '01': ('Černá', '#1A1A1A'), '02': ('Námořnická modrá', '#1F2A44'),
    '03': ('Světle šedý melír', '#D3D3D3'), '04': ('Žlutá', '#F4D03F'), '05': ('Královská modrá', '#3B5CC4'),
    '06': ('Lahvově zelená', '#0B5345'), '07': ('Červená', '#C0392B'), '08': ('Písková', '#D8C8A4'),
    '09': ('Khaki', '#8A8360'), '10': ('Přírodní', '#E8DFC8'), '11': ('Oranžová', '#E67E22'),
    '12': ('Tmavě šedý melír', '#6E6E6E'), '13': ('Burgundská', '#6D1B2B'), '14': ('Azurová modrá', '#1F7A99'),
    '15': ('Nebesky modrá', '#7EC8E3'), '16': ('Kelly zelená', '#4CBB17'), '19': ('Smaragdová', '#0E7C61'),
    '20': ('Antracitový melír', '#3A3A3A'), '21': ('Mandlová', '#E4D4B7'), '23': ('Marlboro červená', '#9B1B23'),
    '24': ('Světle šedá', '#C8C8C8'), '25': ('Starostříbrná', '#BFBFBF'), '26': ('Nugátová', '#8C6B4F'),
    '27': ('Kávová', '#4B3621'), '28': ('Světlé khaki', '#C3B091'), '29': ('Army zelená', '#4B5320'),
    '30': ('Růžová', '#F49AC2'), '32': ('Maskáčová šedá', '#8E9196'), '33': ('Maskáčová hnědá', '#6B4A2E'),
    '34': ('Maskáčová zelená', '#4D5D32'), '36': ('Ocelově šedá', '#71797E'), '38': ('Čokoládová', '#3B2412'),
    '39': ('Trávově zelená', '#6B8E23'), '40': ('Magenta', '#C2185B'), '43': ('Rododendronová', '#A6567C'),
    '44': ('Modrý atol', '#4FA6C9'), '47': ('Levandulová', '#B497BD'), '49': ('Fuchsiová červená', '#C2185B'),
    '51': ('Ledově šedá', '#D6D9DB'), '59': ('Tyrkysová', '#30D5C8'), '60': ('Denim', '#4A6C8C'),
    '62': ('Limetková', '#BFD131'), '63': ('Malinová růžová', '#E3006D'), '64': ('Fialová', '#6A3A8A'),
    '67': ('Kastorová šedá', '#8A8D8F'), '69': ('Military zelená', '#5F6B3C'), '70': ('Snorkel modrá', '#243A5E'),
    '71': ('Formula červená', '#C8102E'), '72': ('Ombre modrá', '#4A77A8'), '77': ('Tmavě námořnická', '#141B2D'),
    '80': ('Pletená šedá', '#9C9C9C'), '82': ('Světle modrá', '#A9CCE3'), '83': ('Světlý antracit', '#54595D'),
    '84': ('Pletená modrá', '#3B5998'), '85': ('Bourbon vanilková', '#E8D8B0'), '86': ('Granátová', '#7B241C'),
    '87': ('Půlnoční modrá', '#1B2A4A'), '88': ('Neonová mandarinková', '#FF8C42'), '89': ('Neonová růžová', '#FF1493'),
    '90': ('Neonová žlutá', '#F4FA58'), '91': ('Neonová oranžová', '#FF5E00'), '92': ('Jablkově zelená', '#8DB600'),
    '93': ('Petrolejová modrá', '#0E4D5C'), '94': ('Ebenová šedá', '#4D4D4D'), '95': ('Mátová', '#9FE2BF'),
    '96': ('Citronová', '#F7E017'), '97': ('Fluorescenční žlutá', '#DFFF00'), '98': ('Fluorescenční oranžová', '#FF6700'),
    'A1': ('Korálová', '#FF6F61'), 'A2': ('Mandarinkově oranžová', '#F28C28'), 'A3': ('Avokádová zelená', '#568203'),
    'A4': ('Stříbrně šedá', '#B0B0B0'), 'A7': ('Mrazivá', '#E8ECEF'), 'A8': ('Světlý denim', '#7392B7'),
    'A9': ('Tmavý denim', '#2C3E50'), 'C1': ('Maskáčová petrolejová', '#2F4F4F'), 'C2': ('Maskáčová tmavě šedá', '#3B3B3B'),
    'C3': ('Pletená světle šedá', '#D0D0D0'), 'C4': ('Pletená Marlboro červená', '#9B1B23'), 'C5': ('Cameo', '#EFD9C4'),
    'C6': ('Melír modrá/bílá', '#AEB6C3'), 'C7': ('Bouřkově šedý melír', '#7A7D7E'), 'M1': ('Černý melír', '#2B2B2B'),
    'M2': ('Tmavý denim melír', '#38506B'), 'M3': ('Popelavý melír', '#B2AFA3'), 'M9': ('Melír Sunset', '#D98880'),
}

# Older, pre-Malfini word-coded colours (`gender_male_color_white_01`,
# `gender_bags_color_bruntlimet`, ...). Numeric suffixes here are NOT Malfini
# codes - they come from a different, now-undocumented legacy naming scheme.
READABLE_COLORS = {
    'white': ('Bílá', '#FFFFFF'), 'black': ('Černá', '#000000'), 'dark_gray': ('Tmavě šedá', '#4D4D4D'),
    'darkgray': ('Tmavě šedá', '#4D4D4D'), 'yellow': ('Žlutá', '#F4D03F'), 'orange': ('Oranžová', '#E67E22'),
    'red': ('Červená', '#C0392B'), 'turquoise': ('Tyrkysová', '#30D5C8'), 'turqoise': ('Tyrkysová', '#30D5C8'),
    'royal': ('Královská modrá', '#3B5CC4'), 'pistaccio': ('Pistáciová', '#93C572'),
    'grass_green': ('Trávově zelená', '#6B8E23'), 'rossette': ('Rosette růžová', '#C2185B'),
    'light_pink': ('Světle růžová', '#F8C8DC'), 'purple': ('Fialová', '#6A3A8A'),
    'oasis_green': ('Oasis zelená', '#2E8B57'), 'lightgray': ('Světle šedá', '#C8C8C8'), 'pink': ('Růžová', '#F49AC2'),
}

# Original (pre-gender-split) base colour fields, e.g. `color_cervena`.
BASE_COLORS = {
    'cervena': ('Červená', '#C0392B'), 'svetle_modra': ('Světle modrá', '#A9CCE3'),
    'tmave_modra': ('Tmavě modrá', '#1F3A5F'), 'bila': ('Bílá', '#FFFFFF'), 'cerna': ('Černá', '#000000'),
    'svetle_zelena': ('Světle zelená', '#A9DFBF'), 'tmave_zelena': ('Tmavě zelená', '#196F3D'),
    'zluta': ('Žlutá', '#F4D03F'), 'oranzova': ('Oranžová', '#E67E22'),
}

# Legacy size token -> new Size enum value. Legacy XS/XXXL and the infant
# sizes (months/2R/34R/56R/78R) have no equivalent in the new Size enum
# (S..XXL plus child sizes by height in cm) and are intentionally dropped.
SIZE_MAP = {
    's': Size.S, 'm': Size.M, 'l': Size.L, 'xl': Size.XL, 'xxl': Size.XXL,
    '4y': Size.CHILD_110, '6y': Size.CHILD_122, '8y': Size.CHILD_134, '10y': Size.CHILD_146, '12y': Size.CHILD_158,
}

# (regex, cut_key_or_None, product_type_name, kind). cut_key_or_None is
# looked up in CUT_NAMES; None means UNISEX_CUT. Order matters: more specific
# patterns (hoodies/pure/bags) must be tried before the plain gender pattern.
COLUMN_PATTERNS = [
    (re.compile(r'^gender_(male|female)_hoodies_cape_color_(.+)$'), 'gender', 'Mikina Cape', 'color'),
    (re.compile(r'^gender_(male|female)_hoodies_cape_size_(.+)$'), 'gender', 'Mikina Cape', 'size'),
    (re.compile(r'^gender_(male|female)_hoodies_moon_color_(.+)$'), 'gender', 'Mikina Moon', 'color'),
    (re.compile(r'^gender_(male|female)_hoodies_moon_size_(.+)$'), 'gender', 'Mikina Moon', 'size'),
    (re.compile(r'^gender_female_pure_color_(.+)$'), 'female', 'Pure', 'color'),
    (re.compile(r'^gender_female_pure_size_(.+)$'), 'female', 'Pure', 'size'),
    (re.compile(r'^gender_bags_color_(.+)$'), None, 'Taška', 'color'),
    (re.compile(r'^gender_(male|female|children)_color_(.+)$'), 'gender', 'Tričko', 'color'),
    (re.compile(r'^gender_(male|female|children)_size_(.+)$'), 'gender', 'Tričko', 'size'),
    (re.compile(r'^color_(.+)$'), None, 'Tričko', 'color'),
    (re.compile(r'^size_(.+)$'), None, 'Tričko', 'size'),
]


def classify_column(column):
    """Return (bucket, kind, code) for a products flag column, or None if it
    isn't a colour/size flag at all (e.g. `name`, `price`, `visible`)."""
    for pattern, cut_key, product_type, kind in COLUMN_PATTERNS:
        m = pattern.match(column)
        if not m:
            continue
        if cut_key == 'gender':
            cut_name = CUT_NAMES[m.group(1)]
            code = m.group(2)
        elif cut_key is None:
            cut_name = UNISEX_CUT
            code = m.group(1)
        else:
            cut_name = CUT_NAMES[cut_key]
            code = m.group(1)
        return (cut_name, product_type), kind, code
    return None


# Malfini-coded columns are named `<style>_<color_code>_A` or
# `<style>_<color_code>_A_lb` (e.g. `137_00_A_lb`, `129_A2_A`) - the style
# number identifies the garment model, not the colour.
MALFINI_CODE_RE = re.compile(r'^\d+_([0-9]{2}|A[0-9])_A(?:_lb)?$')


def resolve_color(code):
    """Resolve a legacy colour code to (name, hex), trying the Malfini chart
    first, then the older readable-word scheme, then the original base
    fields. Falls back to the raw code with a neutral placeholder hex if it
    matches none of them, so nothing is silently dropped."""
    if code in MALFINI_COLORS:
        return MALFINI_COLORS[code]
    if code in READABLE_COLORS:
        return READABLE_COLORS[code]
    if code in BASE_COLORS:
        return BASE_COLORS[code]
    m = MALFINI_CODE_RE.match(code)
    if m and m.group(1) in MALFINI_COLORS:
        return MALFINI_COLORS[m.group(1)]
    # Strip a trailing _NN/_A/_A_lb suffix some unknown codes carry, and
    # try again as a word-based code before giving up.
    stripped = re.sub(r'(_[0-9]+)?(_A)?(_lb)?$', '', code)
    if stripped in READABLE_COLORS:
        return READABLE_COLORS[stripped]
    return code.replace('_', ' ').title(), '#CCCCCC'


def _unescape_mysql_string(raw):
    escapes = {'n': '\n', 'r': '\r', 't': '\t', '0': '\0', 'Z': '\x1a'}
    out = []
    i = 0
    while i < len(raw):
        c = raw[i]
        if c == '\\' and i + 1 < len(raw):
            nxt = raw[i + 1]
            out.append(escapes.get(nxt, nxt))
            i += 2
        else:
            out.append(c)
            i += 1
    return ''.join(out)


def _split_row_values(row_str):
    """Split the inner content of one `(...)` VALUES tuple into Python
    values, respecting quoted strings with backslash escapes."""
    values = []
    i, n = 0, len(row_str)
    while i < n:
        while i < n and row_str[i] in ' \t\n\r':
            i += 1
        if i >= n:
            break
        if row_str[i] == "'":
            j = i + 1
            buf = []
            while j < n:
                if row_str[j] == '\\' and j + 1 < n:
                    buf.append(row_str[j])
                    buf.append(row_str[j + 1])
                    j += 2
                    continue
                if row_str[j] == "'":
                    break
                buf.append(row_str[j])
                j += 1
            values.append(_unescape_mysql_string(''.join(buf)))
            i = j + 1
        else:
            j = i
            while j < n and row_str[j] != ',':
                j += 1
            token = row_str[i:j].strip()
            if token.upper() == 'NULL':
                values.append(None)
            else:
                try:
                    values.append(int(token))
                except ValueError:
                    try:
                        values.append(float(token))
                    except ValueError:
                        values.append(token)
            i = j
        while i < n and row_str[i] in ' \t\n\r':
            i += 1
        if i < n and row_str[i] == ',':
            i += 1
    return values


def _iter_row_tuples(values_blob):
    """Yield the inner content of each top-level `(...)` tuple, tracking
    quote state so parens inside quoted text (HTML in descriptions etc.)
    don't confuse tuple boundaries."""
    i, n = 0, len(values_blob)
    while i < n:
        while i < n and values_blob[i] != '(':
            i += 1
        if i >= n:
            break
        start = i
        depth, in_str = 0, False
        while i < n:
            c = values_blob[i]
            if in_str:
                if c == '\\' and i + 1 < n:
                    i += 2
                    continue
                if c == "'":
                    in_str = False
                i += 1
                continue
            if c == "'":
                in_str = True
                i += 1
                continue
            if c == '(':
                depth += 1
            elif c == ')':
                depth -= 1
                if depth == 0:
                    i += 1
                    break
            i += 1
        yield values_blob[start + 1:i - 1]


def extract_rows(sql_text, table):
    """Parse every `INSERT INTO `table`` statement for one legacy table into
    a list of {column: value} dicts."""
    pattern = re.compile(
        r'INSERT INTO `' + re.escape(table) + r'`\s*\(([^)]*)\)\s*VALUES\s*(.*?);\n', re.S,
    )
    rows = []
    for m in pattern.finditer(sql_text):
        cols = [c.strip().strip('`') for c in m.group(1).split(',')]
        for row_str in _iter_row_tuples(m.group(2)):
            values = _split_row_values(row_str)
            rows.append(dict(zip(cols, values)))
    return rows


class Command(BaseCommand):
    help = (
        'Import categories, colors, cuts, product types and garment variant '
        'combinations from the legacy MariaDB dump (sql/trikonos.sql) into the '
        'current catalog lookup tables. See the module docstring for scope and caveats.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--file', default=str(DEFAULT_DUMP_PATH),
            help=f'Path to the legacy .sql dump (default: {DEFAULT_DUMP_PATH}).',
        )
        parser.add_argument(
            '--dry-run', action='store_true',
            help='Print what would be imported without writing to the database.',
        )

    def handle(self, *args, **options):
        dump_path = Path(options['file'])
        if not dump_path.exists():
            raise CommandError(f'No such file: {dump_path}')
        sql_text = dump_path.read_text(encoding='utf-8', errors='replace')

        with transaction.atomic():
            self._import_categories(sql_text)
            self._import_products_lookups(sql_text)
            if options['dry_run']:
                transaction.set_rollback(True)
                self.stdout.write(self.style.WARNING('Dry run - no changes were saved.'))

    def _import_categories(self, sql_text):
        created, updated, skipped = 0, 0, 0
        for row in extract_rows(sql_text, 'categories'):
            name, slug = row.get('name'), row.get('url_name')
            if not name or not slug:
                skipped += 1
                continue
            position_raw = row.get('position') or ''
            position = int(position_raw) if str(position_raw).isdigit() else 0
            _obj, was_created = Category.objects.update_or_create(
                slug=slug, defaults={'name': name, 'position': position, 'is_active': True},
            )
            created += was_created
            updated += not was_created
        self.stdout.write(f'categories: {created} created, {updated} updated, {skipped} skipped (no name/slug)')

    def _import_products_lookups(self, sql_text):
        rows = extract_rows(sql_text, 'products')
        if not rows:
            self.stdout.write(self.style.WARNING('No rows found in the `products` table - nothing to import.'))
            return

        columns = rows[0].keys()
        classified = {col: classify_column(col) for col in columns}
        classified = {col: spec for col, spec in classified.items() if spec is not None}

        color_codes_seen = set()
        bucket_colors = {}
        bucket_sizes = {}
        skipped_sizes = set()

        for row in rows:
            for col, (bucket, kind, code) in classified.items():
                if row.get(col) != 'Y':
                    continue
                if kind == 'color':
                    color_codes_seen.add(code)
                    bucket_colors.setdefault(bucket, set()).add(code)
                else:
                    mapped = SIZE_MAP.get(code.lower())
                    if mapped is None:
                        skipped_sizes.add(code)
                        continue
                    bucket_sizes.setdefault(bucket, set()).add(mapped)

        color_objs = {}
        for code in sorted(color_codes_seen):
            name, hex_value = resolve_color(code)
            obj, _created = Color.objects.update_or_create(
                name=name, defaults={'hex_value': hex_value, 'is_active': False},
            )
            color_objs[code] = obj
        self.stdout.write(f'colors: {len(color_objs)} legacy codes resolved to {len({o.pk for o in color_objs.values()})} Color rows (is_active=False)')

        cut_objs = {}
        product_type_objs = {}
        variants_created = 0
        for bucket in set(bucket_colors) | set(bucket_sizes):
            cut_name, product_type_name = bucket
            if cut_name not in cut_objs:
                cut_objs[cut_name], _ = Cut.objects.update_or_create(name=cut_name, defaults={'is_active': True})
            if product_type_name not in product_type_objs:
                product_type_objs[product_type_name], _ = ProductType.objects.update_or_create(
                    name=product_type_name, defaults={'price': 0, 'is_active': False},
                )
            codes = bucket_colors.get(bucket, set())
            sizes = bucket_sizes.get(bucket, set())
            for code in codes:
                for size in sizes:
                    _obj, created = GarmentVariant.objects.get_or_create(
                        product_type=product_type_objs[product_type_name],
                        cut=cut_objs[cut_name],
                        color=color_objs[code],
                        size=size,
                    )
                    variants_created += created

        self.stdout.write(f'cuts: {len(cut_objs)}, product types: {len(product_type_objs)} (is_active=False)')
        self.stdout.write(f'garment variants: {variants_created} created')
        if skipped_sizes:
            self.stdout.write(self.style.WARNING(
                f'skipped {len(skipped_sizes)} legacy size codes with no Size enum equivalent: '
                f'{", ".join(sorted(skipped_sizes))}'
            ))
