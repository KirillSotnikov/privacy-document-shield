#!/usr/bin/env python3
"""
Week 6 synthetic browser-test fixture: a one-page rental application form.

All values are invented: example.com e-mail, NANP 555-01xx phone, the
documented ECBS sample IBAN (GB82 WEST 1234 5698 7654 32) and fictional names.
Deterministic output (fixed text, fonts and size; no randomness).

Usage: python3 -I scripts/fixtures/make_week6_fixtures.py
"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'fixtures', 'synthetic', 'week6')
SANS = '/usr/share/fonts/liberation-sans/LiberationSans-Regular.ttf'
BOLD = '/usr/share/fonts/liberation-sans/LiberationSans-Bold.ttf'

LINES = [
    ('Applicant name:', 'Riley Example'),
    ('Email:', 'riley.example@example.com'),
    ('Phone:', '(202) 555-0147'),
    ('Date of birth:', '14 March 1991'),
    ('Current address:', '42 Maple Street, Springfield, IL 62704'),
    ('Employer:', 'Mockford Logistics'),
    ('Start date:', '03/15/2021'),
    ('Annual income:', '$54,000'),
    ('Total assets:', '$12,500'),
    ('Bank account (IBAN):', 'GB82 WEST 1234 5698 7654 32'),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    img = Image.new('RGB', (1275, 1650), 'white')
    d = ImageDraw.Draw(img)
    title, body = ImageFont.truetype(BOLD, 40), ImageFont.truetype(SANS, 30)
    d.text((90, 90), 'RENTAL APPLICATION', font=title, fill='black')
    d.text((90, 150), 'Synthetic specimen for software testing - not a real person', font=body, fill=(90, 90, 90))
    y = 260
    for label, value in LINES:
        d.text((90, y), label, font=body, fill='black')
        d.text((470, y), value, font=body, fill='black')
        y += 72
    d.text((90, y + 40), 'Signature: ________________________', font=body, fill='black')
    img.save(os.path.join(OUT, 'rental_application.png'), optimize=False)


if __name__ == '__main__':
    main()
