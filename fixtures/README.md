# Synthetic development and recording fixtures

All content is fictional; example.com/.org/.net and NANP 555-01xx numbers are reserved example values. These are NOT actual IDs, identity documents, or measured benchmark evidence. Do not use them as held-out evaluation data. The app must recognize text from actual input, never read `manifest.json` at runtime.

| File | Purpose | Expected behavior |
|---|---|---|
| `demo_contact.png` | Primary recording fixture | Preview, actual OCR, candidates: alex@example.com, (202) 555-0142, 1995-05-14 |
| `demo_contact_alt.jpg` | Alternate valid input | Different candidates: jordan@example.org, (415) 555-0136, 1988-11-23 |
| `demo_two_pages.pdf` | Optional PDF/multipage feature | Two pages, distinct sets of values |
| `unsafe_overlay_control.pdf` | Future verification negative control | Black rectangle hides hidden@example.net visually, but text remains extractable; never call this sanitized |
| `corrupt_image.png` | Negative intake test | Intentionally truncated; must reject gracefully |
| `manifest.json` | Fixture hashes and ground truth | Expected values, zero-based page, normalized top-left text bounds; approximate reference boxes, not OCR measurements |

Names are fictional; automatic name recognition is deferred. Dates represent example birth dates, not real people. Ground truth only identifies the three intended supported demo fields per clean page, and is not a comprehensive evaluation of false positives. The PNG and first PDF page depict the same layout; do not split duplicates across future train/dev and held-out sets. The second JPEG and second PDF page likewise correspond. The unsafe overlay PDF is a deliberately insecure control, not an example of PDS output. Its recoverable text was checked with PyMuPDF when generating this package; application tests have not been run.
