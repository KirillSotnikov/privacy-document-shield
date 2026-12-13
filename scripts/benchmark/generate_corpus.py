#!/usr/bin/env python3
"""
Synthetic benchmark corpus for the detection engine.

Everything here is generated: names are random combinations from small lists of
common given names / surnames, e-mail domains are the reserved example.* domains,
IP addresses come from documentation/private ranges, MRZs use ICAO's fictional
issuing state "UTO", card numbers use network test prefixes, and every secret is
random and non-functional. No value refers to a real person, account or system.

Two splits with DIFFERENT templates, label wording, fonts and seeds:
  dev       — used while developing recognizers (templates A, Liberation Sans/Mono)
  heldout   — written before evaluation and never used for tuning
              (templates B: stacked labels, tables, dotted leaders, other phrasing,
               serif / humanist fonts)
Each split has clean pages, negative pages (no sensitive data) and a degraded
copy of some pages (blur, noise, JPEG artefacts, slight rotation).

Output: benchmark/corpus/<split>/<page>.png + benchmark/corpus/manifest.json with
ground truth boxes (value text only, in image pixels). The corpus is regenerated
deterministically and is not committed (see .gitignore).

Usage: python3 -I scripts/benchmark/generate_corpus.py [--out benchmark/corpus]
"""
import argparse
import base64
import io
import json
import os
import random
import string

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1530, 1980
FONTS = {
    'sans': '/usr/share/fonts/liberation-sans/LiberationSans-Regular.ttf',
    'sans-bold': '/usr/share/fonts/liberation-sans/LiberationSans-Bold.ttf',
    'mono': '/usr/share/fonts/liberation-mono/LiberationMono-Regular.ttf',
    'serif': '/usr/share/fonts/liberation-serif/LiberationSerif-Regular.ttf',
    'serif-bold': '/usr/share/fonts/liberation-serif/LiberationSerif-Bold.ttf',
    'open': '/usr/share/fonts/open-sans/OpenSans-Regular.ttf',
    'carlito': '/usr/share/fonts/google-carlito-fonts/Carlito-Regular.ttf',
}

FIRST = 'Alex Jamie Morgan Riley Casey Jordan Taylor Avery Quinn Rowan Elena Marta Olena Piotr Lukas Sofia Daniel Maria Ivan Anna Noah Liam Emma Mia Jonas Lena Oskar Zofia Taras Iryna'.split()
LAST = 'Example Sample Testwood Placeholder Mockford Fictor Demoley Kowalczyk Nowicka Shevchenko Bondar Schneider Fischer Wagner Martin Bernard Dubois Novak Horvat Lindqvist Moreau Keller Brandt Ostrowski Melnyk Tkachenko Hughes Patel Okafor Reyes'.split()
STREETS = 'Maple Oak Cedar Elm Pine Lakeview Hillcrest Sunset Riverside Willow Birch Meadow Park Spring Harbor'.split()
STYPES = 'Street St Avenue Ave Road Rd Lane Drive Court Boulevard Way Place'.split()
CITIES = [('Springfield', 'IL'), ('Riverton', 'WY'), ('Fairview', 'OR'), ('Madison', 'WI'), ('Georgetown', 'TX'), ('Clinton', 'NY'), ('Salem', 'MA'), ('Franklin', 'TN')]
FILLER = (
    'Please review the information below and contact the office if anything is incorrect. '
    'This summary was prepared for internal processing and reflects the details provided at the time of the request. '
    'Totals and quantities are shown in the currency of the account unless stated otherwise. '
    'Version 2.4.1 of the form applies to all submissions received after the effective date. '
    'Keep this page for your records; reference numbers are listed where applicable.'
).split('. ')


# Release-gate group of each ground-truth entity (DETECTION_ENGINE_SPEC.md §7).
# G1 = clean structured identifiers, G2 = label-dependent identifiers, G3 = names
# and addresses, R = reported only. A field can override its group (e.g. a random
# api_key value is label-dependent, not a provider token format).
GROUP = {
    'EMAIL_ADDRESS': 'G1', 'PHONE_NUMBER': 'G1', 'US_SSN': 'G1', 'CREDIT_CARD_NUMBER': 'G1', 'IBAN': 'G1',
    'IPV4_ADDRESS': 'G1', 'JWT_TOKEN': 'G1', 'AUTHORIZATION_HEADER': 'G1', 'MRZ': 'G1', 'PL_PESEL': 'G1', 'PL_NIP': 'G1',
    'API_KEY': 'G1', 'ACCESS_TOKEN': 'G1',
    'DATE_OF_BIRTH': 'G2', 'BANK_ACCOUNT_NUMBER': 'G2', 'US_ROUTING_NUMBER': 'G2', 'PASSPORT_NUMBER': 'G2',
    'HEALTH_INSURANCE_ID': 'G2', 'INSURANCE_POLICY_NUMBER': 'G2', 'MEDICAL_RECORD_NUMBER': 'G2', 'EMPLOYEE_ID': 'G2',
    'PASSWORD': 'G2', 'UA_TAX_ID': 'G2', 'CA_SIN': 'G2', 'UK_NINO': 'G2', 'DE_TAX_ID': 'G2',
    'CARD_SECURITY_CODE': 'G2', 'CARD_EXPIRATION_DATE': 'G2', 'NATIONAL_ID': 'G2',
    'PERSON_NAME': 'G3', 'FIRST_NAME': 'G3', 'LAST_NAME': 'G3', 'PATIENT_NAME': 'G3', 'HOME_ADDRESS': 'G3',
}
# Annotation alternatives: both types are a correct reading of the field.
ALT = {'AUTHORIZATION_HEADER': ['JWT_TOKEN']}


def luhn_digit(s):
    t = 0
    for i, ch in enumerate(reversed(s)):
        d = int(ch)
        if i % 2 == 0:
            d = d * 2 - 9 if d * 2 > 9 else d * 2
        t += d
    return str((10 - t % 10) % 10)


class Gen:
    def __init__(self, seed):
        self.r = random.Random(seed)

    def name(self):
        return f'{self.r.choice(FIRST)} {self.r.choice(LAST)}'

    def email(self, name=None):
        n = (name or self.name()).lower().split()
        return f'{n[0]}.{n[1]}{self.r.randint(1, 99)}@' + self.r.choice(['example.com', 'example.org', 'example.net'])

    def phone(self):
        style = self.r.randint(0, 2)
        a, b = self.r.choice(['202', '312', '415', '617', '718', '303']), f'01{self.r.randint(0, 99):02d}'
        if style == 0:
            return f'({a}) 555-{b}'
        if style == 1:
            return f'{a}-555-{b}'
        return f'+1 {a} 555 {b}'

    def phone_intl(self):
        return f'+48 {self.r.randint(500, 799)} {self.r.randint(100, 999)} {self.r.randint(100, 999)}'

    def date(self, y0=1950, y1=2004, style=None):
        y, m, d = self.r.randint(y0, y1), self.r.randint(1, 12), self.r.randint(1, 28)
        style = self.r.randint(0, 3) if style is None else style
        months = 'January February March April May June July August September October November December'.split()
        return [f'{y:04d}-{m:02d}-{d:02d}', f'{m:02d}/{d:02d}/{y:04d}', f'{d} {months[m - 1]} {y}', f'{months[m - 1][:3]} {d}, {y}'][style]

    def ssn(self):
        while True:
            a = self.r.randint(1, 665)
            if a != 666:
                break
        return f'{a:03d}-{self.r.randint(1, 99):02d}-{self.r.randint(1, 9999):04d}'

    def card(self):
        prefix = self.r.choice(['411111', '424242', '555555', '222300', '378282', '371449'])
        n = 15 if prefix.startswith('37') else 16
        body = prefix + ''.join(self.r.choice(string.digits) for _ in range(n - len(prefix) - 1))
        num = body + luhn_digit(body)
        if n == 15:
            return f'{num[:4]} {num[4:10]} {num[10:]}'
        return ' '.join(num[i:i + 4] for i in range(0, 16, 4))

    def iban(self):
        cc, bban = self.r.choice([
            ('DE', ''.join(self.r.choice(string.digits) for _ in range(18))),
            ('GB', 'WEST' + ''.join(self.r.choice(string.digits) for _ in range(14))),
            ('PL', ''.join(self.r.choice(string.digits) for _ in range(24))),
            ('NL', 'ABNA' + ''.join(self.r.choice(string.digits) for _ in range(10))),
        ])
        num = ''.join(str(ord(c) - 55) if c.isalpha() else c for c in bban + cc + '00')
        check = 98 - int(num) % 97
        s = f'{cc}{check:02d}{bban}'
        return ' '.join(s[i:i + 4] for i in range(0, len(s), 4))

    def account(self):
        return ''.join(self.r.choice(string.digits) for _ in range(self.r.randint(8, 12)))

    def routing(self):
        while True:
            d = f'{self.r.choice([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 22, 26, 31, 32, 61, 63, 67]):02d}' + ''.join(self.r.choice(string.digits) for _ in range(6))
            for last in range(10):
                x = d + str(last)
                n = [int(c) for c in x]
                if (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 == 0:
                    return x

    def passport(self):
        return self.r.choice(string.ascii_uppercase) + ''.join(self.r.choice(string.digits) for _ in range(8))

    def ident(self, prefix, n=6):
        return f'{prefix}{"".join(self.r.choice(string.digits) for _ in range(n))}'

    def address(self):
        num = self.r.randint(10, 9999)
        city, st = self.r.choice(CITIES)
        return f'{num} {self.r.choice(STREETS)} {self.r.choice(STYPES)}', f'{city}, {st} {self.r.randint(10000, 99999)}'

    def money(self):
        return f'${self.r.randint(28, 240)},{self.r.randint(0, 999):03d}'

    def ipv4(self):
        return self.r.choice([f'10.{self.r.randint(0, 255)}.{self.r.randint(0, 255)}.{self.r.randint(1, 254)}', f'192.168.{self.r.randint(0, 255)}.{self.r.randint(1, 254)}', f'203.0.113.{self.r.randint(1, 254)}', f'198.51.100.{self.r.randint(1, 254)}'])

    def rand(self, alphabet, n):
        return ''.join(self.r.choice(alphabet) for _ in range(n))

    def aws(self):
        return 'AKIA' + self.rand(string.ascii_uppercase + '234567', 16)

    def ghp(self):
        return 'ghp_' + self.rand(string.ascii_letters + string.digits, 36)

    def jwt(self):
        b = lambda o: base64.urlsafe_b64encode(json.dumps(o, separators=(',', ':')).encode()).decode().rstrip('=')
        return f'{b({"alg": "HS256", "typ": "JWT"})}.{b({"sub": self.rand(string.digits, 4)})}.{self.rand(string.ascii_letters + string.digits + "-_", 24)}'

    def secret(self):
        return self.rand(string.ascii_letters + string.digits, self.r.randint(14, 22))

    # --- country packs (independent reference implementations) ---
    def pesel(self):
        y, m, d = self.r.randint(1950, 2005), self.r.randint(1, 12), self.r.randint(1, 28)
        mm = m + (20 if y >= 2000 else 0)
        s = f'{y % 100:02d}{mm:02d}{d:02d}{self.rand(string.digits, 4)}'
        w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]
        return s + str((10 - sum(int(a) * b for a, b in zip(s, w)) % 10) % 10)

    def nip(self):
        while True:
            s = self.rand(string.digits, 9)
            c = sum(int(a) * b for a, b in zip(s, [6, 5, 7, 2, 3, 4, 5, 6, 7])) % 11
            if c != 10 and s[0] != '0':
                x = s + str(c)
                return f'{x[:3]}-{x[3:6]}-{x[6:8]}-{x[8:]}'

    def rnokpp(self):
        s = str(self.r.randint(1, 4)) + self.rand(string.digits, 8)
        w = [-1, 5, 7, 9, 4, 6, 10, 5, 7]
        return s + str((sum(int(a) * b for a, b in zip(s, w)) % 11) % 10)

    def sin(self):
        body = str(self.r.choice([1, 2, 3, 4, 5, 6, 7, 9])) + self.rand(string.digits, 7)
        x = body + luhn_digit(body)
        return f'{x[:3]} {x[3:6]} {x[6:]}'

    def nino(self):
        a = self.r.choice('ABCEGHJKLMNPRSTWXYZ')
        b = self.r.choice('ABCEGHJKLMNPRSTWXYZ')
        if a + b in ('BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'):
            return self.nino()
        d = self.rand(string.digits, 6)
        return f'{a}{b} {d[:2]} {d[2:4]} {d[4:]} {self.r.choice("ABCD")}'

    def de_idnr(self):
        while True:
            digits = self.r.sample('0123456789', 9)
            if digits[0] == '0':
                continue
            dup = self.r.choice(digits)
            first = digits[:]
            pos = self.r.randint(1, 9)
            first.insert(pos, dup)
            s = ''.join(first[:10])
            if s[0] == '0' or any(s[i] == s[i + 1] == s[i + 2] for i in range(8)):
                continue
            p = 10
            for ch in s:
                t = (int(ch) + p) % 10 or 10
                p = (t * 2) % 11
            c = 11 - p
            return s + str(0 if c == 10 else c)

    def mrz_td3(self, surname, given, passport, dob, exp):
        def cd(f):
            v = lambda ch: int(ch) if ch.isdigit() else (ord(ch) - 55 if ch.isalpha() else 0)
            return str(sum(v(c) * [7, 3, 1][i % 3] for i, c in enumerate(f)) % 10)
        l1 = f'P<UTO{surname.upper()}<<{given.upper().replace(" ", "<")}'
        l1 = (l1 + '<' * 44)[:44]
        pn = (passport + '<' * 9)[:9]
        opt = '<' * 14
        l2 = pn + cd(pn) + 'UTO' + dob + cd(dob) + self.r.choice('MF') + exp + cd(exp) + opt + cd(opt)
        l2 = l2 + cd(l2[0:10] + l2[13:20] + l2[21:43])
        return l1, l2


def mrz_cd(f):
    v = lambda ch: int(ch) if ch.isdigit() else (ord(ch) - 55 if ch.isalpha() else 0)
    return str(sum(v(c) * [7, 3, 1][i % 3] for i, c in enumerate(f)) % 10)


def mrz_td1(g, surname, given, docno, dob, exp):
    """ICAO 9303 Part 5 TD1 (3 x 30). Fictional issuing state UTO."""
    dn = (docno + '<' * 9)[:9]
    l1 = ('I<UTO' + dn + mrz_cd(dn) + '<' * 15)[:30]
    l2 = dob + mrz_cd(dob) + g.r.choice('MF') + exp + mrz_cd(exp) + 'UTO' + '<' * 11
    comp = l1[5:30] + l2[0:7] + l2[8:15] + l2[18:29]
    l2 = l2 + mrz_cd(comp)
    l3 = (f'{surname.upper()}<<{given.upper()}' + '<' * 30)[:30]
    return l1, l2, l3


class Page:
    def __init__(self, font_family, size=30):
        self.img = Image.new('RGB', (W, H), 'white')
        self.d = ImageDraw.Draw(self.img)
        self.fam = font_family
        self.size = size
        self.font = ImageFont.truetype(FONTS[font_family], size)
        self.bold = ImageFont.truetype(FONTS.get(font_family + '-bold', FONTS[font_family]), size + 8)
        self.mono = ImageFont.truetype(FONTS['mono'], size - 4)
        self.fields = []
        self.y = 120

    def text(self, x, y, s, font=None):
        f = font or self.font
        self.d.text((x, y), s, fill=(25, 25, 25), font=f)
        return self.d.textbbox((x, y), s, font=f)

    def title(self, s):
        self.text(120, self.y, s, self.bold)
        self.y += 90

    def para(self, sentences, width=1250):
        words = ' '.join(sentences).split()
        line = ''
        for w in words:
            if self.d.textlength(line + ' ' + w, font=self.font) > width:
                self.text(120, self.y, line.strip())
                self.y += self.size + 16
                line = ''
            line += ' ' + w
        if line.strip():
            self.text(120, self.y, line.strip())
            self.y += self.size + 16
        self.y += 20

    def field(self, entity, value, box, group=None):
        self.fields.append({'entity': entity, 'alt': ALT.get(entity, []), 'group': group or GROUP.get(entity, 'R'), 'text': value, 'bbox': [box[0], box[1], box[2], box[3]]})

    def inline(self, label, entity, value, x=120, font=None):
        """'Label: value' on one line."""
        f = font or self.font
        lb = self.text(x, self.y, label + ' ', f)
        vb = self.text(lb[2] + 4, self.y, value, f)
        if entity:
            self.field(entity, value, vb)
        self.y += self.size + 26
        return vb

    def columns(self, label, entity, value, gap_x=560, font=None):
        """Label in one column, value in another (form layout)."""
        f = font or self.font
        self.text(120, self.y, label, f)
        vb = self.text(gap_x, self.y, value, f)
        if entity:
            self.field(entity, value, vb)
        self.y += self.size + 26
        return vb

    def stacked(self, label, entity, value, x=120):
        """Small label above the value."""
        small = ImageFont.truetype(FONTS[self.fam], self.size - 8)
        self.text(x, self.y, label, small)
        vb = self.text(x, self.y + self.size, value)
        if entity:
            self.field(entity, value, vb)
        return vb


def contact_form(g, fam):
    p = Page(fam)
    p.title('Customer Information Form')
    p.para(g.r.sample(FILLER, 2))
    name = g.name()
    p.inline('Full name:', 'PERSON_NAME', name)
    p.inline('Email:', 'EMAIL_ADDRESS', g.email(name))
    p.inline('Phone:', 'PHONE_NUMBER', g.phone())
    p.inline('Date of birth:', 'DATE_OF_BIRTH', g.date())
    a1, a2 = g.address()
    b1 = p.inline('Home address:', 'HOME_ADDRESS', a1)
    vb = p.text(b1[0], p.y - 16, a2)
    p.fields[-1]['bbox'] = [min(b1[0], vb[0]), b1[1], max(b1[2], vb[2]), vb[3]]
    p.fields[-1]['text'] += ' ' + a2
    p.y += p.size + 20
    p.inline('SSN:', 'US_SSN', g.ssn())
    p.inline('Passport No.', 'PASSPORT_NUMBER', g.passport())
    p.para(g.r.sample(FILLER, 2))
    return p


def bank_letter(g, fam):
    p = Page(fam)
    p.title('Account Statement Summary')
    p.para(g.r.sample(FILLER, 1))
    name = g.name()
    p.columns('Account holder', 'PERSON_NAME', name)
    p.columns('IBAN', 'IBAN', g.iban())
    p.columns('Account number', 'BANK_ACCOUNT_NUMBER', g.account())
    p.columns('Routing number', 'US_ROUTING_NUMBER', g.routing())
    p.columns('Card number', 'CREDIT_CARD_NUMBER', g.card())
    p.columns('Annual income', 'ANNUAL_INCOME', g.money())
    p.columns('Statement date', None, g.date(2023, 2025))
    p.columns('Total due', None, f'${g.r.randint(10, 999)}.{g.r.randint(0, 99):02d}')
    p.para(g.r.sample(FILLER, 2))
    return p


def tech_screen(g, fam):
    p = Page('mono', 22)
    p.title('deploy/.env (staging)')
    lines = [
        ('APP_ENV=staging', None, None),
        (f'DB_HOST={g.ipv4()}', 'IPV4_ADDRESS', None),
        (f'DB_PASSWORD={g.secret()}', 'PASSWORD', None),
        (f'AWS_ACCESS_KEY_ID={g.aws()}', 'API_KEY', None),
        (f'GITHUB_TOKEN={g.ghp()}', 'ACCESS_TOKEN', None),
        (f'SESSION_TOKEN={g.jwt()}', 'JWT_TOKEN', None),
        ('LOG_LEVEL=info', None, None),
        ('MAX_WORKERS=8', None, None),
    ]
    for s, ent, _ in lines:
        k, v = s.split('=', 1)
        kb = p.text(120, p.y, k + '=')
        vb = p.text(kb[2], p.y, v)
        if ent:
            p.field(ent, v, vb)
        p.y += 44
    p.y += 30
    email = g.email()
    p.inline('# owner:', 'EMAIL_ADDRESS', email)
    return p


def id_page(g, fam):
    p = Page(fam)
    p.title('Passport Data Page (specimen)')
    surname, given = g.r.choice(LAST), g.r.choice(FIRST)
    passport = g.passport()
    p.columns('Surname', 'LAST_NAME', surname)
    p.columns('Given names', 'FIRST_NAME', given)
    p.columns('Nationality', 'NATIONALITY', 'Utopian')
    dob = g.date(1960, 2003, 2)
    p.columns('Date of birth', 'DATE_OF_BIRTH', dob)
    p.columns('Passport No.', 'PASSPORT_NUMBER', passport)
    p.y += 60
    yy = f'{g.r.randint(60, 99)}{g.r.randint(1, 12):02d}{g.r.randint(1, 28):02d}'
    ex = f'{g.r.randint(27, 35)}{g.r.randint(1, 12):02d}{g.r.randint(1, 28):02d}'
    l1, l2 = g.mrz_td3(surname, given, passport, yy, ex)
    mf = ImageFont.truetype(FONTS['mono'], 30)
    b1 = p.text(80, p.y, l1, mf)
    b2 = p.text(80, p.y + 48, l2, mf)
    p.field('MRZ', l1 + '\n' + l2, [min(b1[0], b2[0]), b1[1], max(b1[2], b2[2]), b2[3]])
    return p


def medical(g, fam):
    p = Page(fam)
    p.title('Patient Visit Summary')
    p.para(g.r.sample(FILLER, 1))
    p.inline('Patient name:', 'PATIENT_NAME', g.name())
    p.inline('MRN:', 'MEDICAL_RECORD_NUMBER', g.ident('MRN-', 7))
    p.inline('Member ID:', 'HEALTH_INSURANCE_ID', g.ident('XGH', 9))
    p.inline('Blood type:', 'BLOOD_TYPE', g.r.choice(['A+', 'O-', 'B+', 'AB+', 'O+']))
    p.inline('ICD-10:', 'ICD_CODE', g.r.choice(['E11.9', 'J45.909', 'I10', 'M54.5', 'K21.9']))
    p.inline('Visit date:', 'MEDICAL_APPOINTMENT_DATE', g.date(2023, 2025))
    p.para(g.r.sample(FILLER, 2))
    return p


def employment(g, fam):
    p = Page(fam)
    p.title('Employment Verification')
    p.para(g.r.sample(FILLER, 1))
    p.inline('Employee name:', 'PERSON_NAME', g.name())
    p.inline('Employee ID:', 'EMPLOYEE_ID', g.ident('E-', 6))
    p.inline('Base salary:', 'SALARY', g.money() + ' per year')
    p.inline('Work email:', 'EMAIL_ADDRESS', g.email())
    p.inline('Mobile:', 'PHONE_NUMBER', g.phone())
    p.para(g.r.sample(FILLER, 2))
    return p


def country_pack(g, fam):
    p = Page(fam)
    p.title('International Applicant Record')
    p.para(g.r.sample(FILLER, 1))
    p.inline('Name:', 'PERSON_NAME', g.name())
    p.inline('PESEL:', 'PL_PESEL', g.pesel())
    p.inline('NIP:', 'PL_NIP', g.nip())
    p.inline('RNOKPP:', 'UA_TAX_ID', g.rnokpp())
    p.inline('SIN:', 'CA_SIN', g.sin())
    p.inline('National Insurance number:', 'UK_NINO', g.nino())
    p.inline('Steuer-ID:', 'DE_TAX_ID', g.de_idnr())
    p.inline('Phone:', 'PHONE_NUMBER', g.phone_intl())
    return p


def negative(g, fam):
    p = Page(fam)
    p.title(g.r.choice(['Product Catalogue', 'Release Notes', 'Order Summary', 'Meeting Agenda']))
    for _ in range(3):
        p.para(g.r.sample(FILLER, 3))
    p.columns('Item', None, f'Widget model {g.r.randint(100, 999)}')
    p.columns('Quantity', None, str(g.r.randint(1, 40)))
    p.columns('Unit price', None, f'${g.r.randint(1, 99)}.{g.r.randint(0, 99):02d}')
    p.columns('Total', None, f'${g.r.randint(100, 9999)}.{g.r.randint(0, 99):02d}')
    p.columns('Version', None, f'{g.r.randint(1, 9)}.{g.r.randint(0, 20)}.{g.r.randint(0, 9)}')
    p.columns('Pages', None, f'{g.r.randint(2, 40)}')
    p.columns('Build', None, f'{g.r.randint(1000, 9999)}-{g.r.randint(10, 99)}')
    p.para(['ISBN 978-3-16-148410-0 is printed on the back cover', 'Call the front desk at extension 42 for help'])
    return p


# ---------------- held-out templates (B) ----------------

def h_stacked_form(g, fam):
    p = Page(fam)
    p.title('Rental Application')
    p.para(g.r.sample(FILLER, 1))
    name = g.name()
    row = [('Applicant name', 'PERSON_NAME', name), ('Birth date', 'DATE_OF_BIRTH', g.date()), ('E-mail', 'EMAIL_ADDRESS', g.email(name))]
    for i, (l, e, v) in enumerate(row):
        p.stacked(l, e, v, 120 + i * 470)
    p.y += 120
    row = [('Mobile no.', 'PHONE_NUMBER', g.phone()), ('Social Security No.', 'US_SSN', g.ssn()), ('Yearly household income', 'ANNUAL_INCOME', g.money())]
    for i, (l, e, v) in enumerate(row):
        p.stacked(l, e, v, 120 + i * 470)
    p.y += 120
    a1, a2 = g.address()
    p.stacked('Current address', 'HOME_ADDRESS', a1, 120)
    p.y += 120
    p.stacked('Employer', None, g.r.choice(['Northwind Traders', 'Contoso Ltd', 'Fabrikam Inc']), 120)
    p.stacked('Acct. number', 'BANK_ACCOUNT_NUMBER', g.account(), 590)
    p.y += 140
    p.para(g.r.sample(FILLER, 2))
    return p


def h_table(g, fam):
    p = Page(fam)
    p.title('Beneficiary Register')
    p.para(g.r.sample(FILLER, 1))
    cols = [120, 560, 900]
    for x, h in zip(cols, ['Name', 'SSN', 'Date of birth']):
        p.text(x, p.y, h, p.bold)
    p.y += 70
    for _ in range(4):
        for x, (ent, val) in zip(cols, [('PERSON_NAME', g.name()), ('US_SSN', g.ssn()), ('DATE_OF_BIRTH', g.date(style=1))]):
            vb = p.text(x, p.y, val)
            p.field(ent, val, vb)
        p.y += 56
    p.y += 40
    p.para(g.r.sample(FILLER, 2))
    return p


def h_leaders(g, fam):
    p = Page(fam)
    p.title('Payment Authorisation')
    items = [
        ('Cardholder', 'PERSON_NAME', g.name()),
        ('Credit card', 'CREDIT_CARD_NUMBER', g.card()),
        ('Expiration date', 'CARD_EXPIRATION_DATE', f'{g.r.randint(1, 12):02d}/{g.r.randint(27, 31)}'),
        ('Security code', 'CARD_SECURITY_CODE', str(g.r.randint(100, 999))),
        ('IBAN', 'IBAN', g.iban()),
        ('Contact e-mail', 'EMAIL_ADDRESS', g.email()),
        ('Telephone', 'PHONE_NUMBER', g.phone()),
        ('Invoice total', None, f'${g.r.randint(100, 999)}.00'),
    ]
    for l, e, v in items:
        p.columns(l, e, v, gap_x=640)
    p.para(g.r.sample(FILLER, 2))
    return p


def h_ticket(g, fam):
    p = Page('mono', 22)
    p.title('Support ticket #4821 (log excerpt)')
    rows = [
        (f'2025-03-11 09:14:02 INFO  connect host={g.ipv4()} port=5432', 'IPV4_ADDRESS', 2, 'host='),
        (f'  Authorization: Bearer {g.jwt()}', 'AUTHORIZATION_HEADER', None, 'Bearer '),
        (f'2025-03-11 09:14:05 WARN  retry using api_key={g.secret()}', 'API_KEY', 'G2', 'api_key='),
        (f'2025-03-11 09:14:07 INFO  reported by {g.email()}', 'EMAIL_ADDRESS', None, 'by '),
        (f'2025-03-11 09:14:09 ERROR token ghp_{g.rand(string.ascii_letters + string.digits, 36)} rejected', 'ACCESS_TOKEN', None, 'token '),
        ('2025-03-11 09:14:10 INFO  build 4.12.0 ok', None, None, None),
    ]
    for line, ent, grp, marker in rows:
        x = 80
        if ent and marker:
            i = line.index(marker) + len(marker)
            pre, rest = line[:i], line[i:]
            val = rest.split()[0]
            post = rest[len(val):]
            b = p.text(x, p.y, pre)
            vb = p.text(b[2], p.y, val)
            p.text(vb[2], p.y, post)
            p.field(ent, val, vb, grp if isinstance(grp, str) else None)
        else:
            p.text(x, p.y, line)
        p.y += 44
    return p


def h_intl(g, fam):
    p = Page(fam)
    p.title('Cross-border Tax Questionnaire')
    p.para(g.r.sample(FILLER, 1))
    items = [
        ('Numer PESEL', 'PL_PESEL', g.pesel()),
        ('Tax number (NIP)', 'PL_NIP', g.nip()),
        ('Individual tax number', 'UA_TAX_ID', g.rnokpp()),
        ('Social insurance no.', 'CA_SIN', g.sin()),
        ('NI number', 'UK_NINO', g.nino()),
        ('Steueridentifikationsnummer', 'DE_TAX_ID', g.de_idnr()),
        ('Contact person', 'PERSON_NAME', g.name()),
    ]
    for l, e, v in items:
        p.columns(l, e, v, gap_x=720)
    return p


def h_insurance(g, fam):
    p = Page(fam)
    p.title('Explanation of Benefits')
    p.para(g.r.sample(FILLER, 1))
    items = [
        ('Member', 'PATIENT_NAME', g.name()),
        ('Subscriber ID', 'HEALTH_INSURANCE_ID', g.ident('W', 9)),
        ('Policy number', 'INSURANCE_POLICY_NUMBER', g.ident('POL-', 8)),
        ('Medical record no.', 'MEDICAL_RECORD_NUMBER', g.ident('', 8)),
        ('DOB', 'DATE_OF_BIRTH', g.date(style=1)),
        ('Diagnosis code', 'ICD_CODE', g.r.choice(['E78.5', 'J30.9', 'I48.91', 'M17.11'])),
        ('Claim amount', None, f'${g.r.randint(50, 2500)}.{g.r.randint(0, 99):02d}'),
    ]
    for l, e, v in items:
        p.columns(l, e, v, gap_x=640)
    p.para(g.r.sample(FILLER, 2))
    return p


def h_idcard(g, fam):
    p = Page(fam)
    p.title('Identity Card (specimen, fictional state)')
    surname, given = g.r.choice(LAST), g.r.choice(FIRST)
    docno = ''.join(g.r.choice(string.ascii_uppercase) for _ in range(3)) + ''.join(g.r.choice(string.digits) for _ in range(6))
    p.stacked('Surname / Nom', 'LAST_NAME', surname, 120)
    p.stacked('Given names / Prénoms', 'FIRST_NAME', given, 700)
    p.y += 120
    p.stacked('Date of birth', 'DATE_OF_BIRTH', g.date(1960, 2003, 2), 120)
    p.stacked('Document no.', 'NATIONAL_ID', docno, 700)
    p.y += 160
    dob = f'{g.r.randint(60, 99)}{g.r.randint(1, 12):02d}{g.r.randint(1, 28):02d}'
    exp = f'{g.r.randint(27, 35)}{g.r.randint(1, 12):02d}{g.r.randint(1, 28):02d}'
    lines = mrz_td1(g, surname, given, docno, dob, exp)
    mf = ImageFont.truetype(FONTS['mono'], 34)
    bs = [p.text(120, p.y + i * 54, ln, mf) for i, ln in enumerate(lines)]
    p.field('MRZ', '\n'.join(lines), [min(b[0] for b in bs), bs[0][1], max(b[2] for b in bs), bs[-1][3]])
    return p


def h_config(g, fam):
    p = Page('mono', 22)
    p.title('config/production.yaml')
    rows = [
        ('database:', None, None),
        (f'  host: {g.ipv4()}', 'IPV4_ADDRESS', 'host: '),
        ('  port: 5432', None, None),
        (f'  password: "{g.secret()}"', 'PASSWORD', 'password: "'),
        ('aws:', None, None),
        (f'  aws_access_key_id = {g.aws()}', 'API_KEY', 'aws_access_key_id = '),
        ('ci:', None, None),
        (f'  token: {g.ghp()}', 'ACCESS_TOKEN', 'token: '),
        (f'  admin_contact: {g.email()}', 'EMAIL_ADDRESS', 'admin_contact: '),
        ('  retries: 3', None, None),
    ]
    for line, ent, marker in rows:
        if ent:
            i = line.index(marker) + len(marker)
            val = line[i:].rstrip('"')
            b = p.text(100, p.y, line[:i])
            vb = p.text(b[2], p.y, val)
            if line.endswith('"'):
                p.text(vb[2], p.y, '"')
            p.field(ent, val, vb)
        else:
            p.text(100, p.y, line)
        p.y += 44
    return p


def h_negative(g, fam):
    p = Page(fam)
    p.title(g.r.choice(['Quarterly Newsletter', 'Installation Guide', 'Price List']))
    for _ in range(3):
        p.para(g.r.sample(FILLER, 3))
    p.columns('SKU', None, f'WX-{g.r.randint(1000, 9999)}-{g.r.randint(10, 99)}')
    p.columns('Price', None, f'EUR {g.r.randint(10, 999)},{g.r.randint(0, 99):02d}')
    p.columns('Release', None, f'v{g.r.randint(1, 5)}.{g.r.randint(0, 20)}.{g.r.randint(0, 30)}')
    p.columns('Room', None, f'B-{g.r.randint(100, 499)}')
    p.columns('Copies', None, str(g.r.randint(100, 5000)))
    p.columns('Reference', None, f'Q{g.r.randint(1, 4)}-{g.r.randint(2023, 2026)}')
    return p


DEV = [contact_form, bank_letter, tech_screen, id_page, medical, employment, country_pack]
HELDOUT = [h_stacked_form, h_table, h_leaders, h_ticket, h_intl, h_insurance, h_idcard, h_config]


def degrade(img, r):
    img = img.rotate(r.uniform(-1.2, 1.2), resample=Image.BICUBIC, expand=False, fillcolor='white')
    img = img.filter(ImageFilter.GaussianBlur(r.uniform(0.6, 1.1)))
    px = img.load()
    for _ in range(W * H // 60):
        x, y = r.randrange(W), r.randrange(H)
        v = r.randint(120, 255)
        px[x, y] = (v, v, v)
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=r.randint(35, 55))
    return Image.open(io.BytesIO(buf.getvalue())).convert('RGB')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='benchmark/corpus')
    ap.add_argument('--per-template', type=int, default=4)
    args = ap.parse_args()
    manifest = {'generator': 'scripts/benchmark/generate_corpus.py', 'width': W, 'height': H, 'pages': []}
    for split, templates, negs, seed, fonts in [
        ('dev', DEV, negative, 1001, ['sans']),
        ('heldout', HELDOUT, h_negative, 9009, ['serif', 'open', 'carlito']),
    ]:
        g = Gen(seed)
        dr = random.Random(seed + 1)
        os.makedirs(os.path.join(args.out, split), exist_ok=True)
        jobs = [(t, i) for t in templates for i in range(args.per_template)] + [(negs, i) for i in range(args.per_template + 2)]
        for n, (tpl, i) in enumerate(jobs):
            fam = fonts[n % len(fonts)]
            page = tpl(g, fam)
            for fld in page.fields:
                assert fld['bbox'][2] <= W - 20 and fld['bbox'][3] <= H - 20, (tpl.__name__, fld['entity'], fld['bbox'])
            pid = f'{split}-{tpl.__name__}-{i}'
            path = os.path.join(args.out, split, pid + '.png')
            page.img.save(path)
            manifest['pages'].append({'id': pid, 'split': split, 'template': tpl.__name__, 'condition': 'clean', 'font': fam, 'negative': tpl in (negative, h_negative), 'file': os.path.relpath(path, args.out), 'fields': page.fields})
            if i % 2 == 0:  # degraded copy of half of the pages (same ground truth; boxes approximate under rotation)
                dpath = os.path.join(args.out, split, pid + '-degraded.png')
                degrade(page.img, dr).save(dpath)
                manifest['pages'].append({'id': pid + '-degraded', 'split': split, 'template': tpl.__name__, 'condition': 'degraded', 'font': fam, 'negative': tpl in (negative, h_negative), 'file': os.path.relpath(dpath, args.out), 'fields': page.fields})
    with open(os.path.join(args.out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f"{len(manifest['pages'])} pages, {sum(len(p['fields']) for p in manifest['pages'])} ground-truth fields -> {args.out}")


if __name__ == '__main__':
    main()
