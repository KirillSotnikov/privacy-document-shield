# Privacy Document Shield — Architecture

**Status:** Proposed design; implementation and testing are pending.

## Overview

Privacy Document Shield is a local-first browser application for removing selected sensitive information from images and PDFs before sharing them. The original document remains unchanged.

## Processing flow

```mermaid
flowchart TD
    A[Import JPG, PNG or PDF] --> B[Validate and render pages]
    B --> C[Local OCR]
    C --> D[PII detection]
    D --> E[Manual review and approval]
    E --> F[Overwrite approved pixel regions]
    F --> G[Encode fresh PNG or PDF]
    G --> H[Verify exported file]
    H -->|Pass| I[Download with limitations]
    H -->|Fail| E
```

## Technical design

| Component | Proposed approach |
| --- | --- |
| Interface | React and TypeScript |
| File intake | Format validation and resource limits |
| Rendering | PDF.js and browser image decoding |
| OCR | Tesseract.js with locally bundled language assets |
| Detection | Pattern matching and contextual rules |
| Review | Editable masks and explicit user approval |
| Export | New PNG or image-only PDF from modified pixels |
| Verification | Reopen output; inspect pixels, text, metadata and embedded objects |
| Session | Temporary in-memory state and best-effort cleanup |

## Core requirements

- Support JPG, PNG and ordinary unencrypted PDFs, including multiple pages.
- Suggest email addresses, phone numbers, dates and at least one documented structured identifier; allow manual masks for other fields.
- Invalidate approval when masks change and block normal export when mandatory checks fail.
- Keep document processing local, without external OCR, persistent document storage or PII logging.
- Do not reuse original PDF text layers, attachments, scripts or metadata in exported files.
- Bound file size, page count, resolution and processing time.
- Evaluate detection precision, recall and F1, export leakage, runtime and output utility using synthetic fixtures only.

## Repository workflow

- `src/`: application source code and module contracts.
- `docs/`: engineering documentation.
- `design/`: architecture diagrams and editable diagram sources.
- `main`: stable project baseline.
- `development`: ongoing changes, reviewed through pull requests into `main`.

## Limitations

Detection may miss sensitive fields. Raster exports may lose searchable text, accessibility features and digital signatures. A successful verification result covers only the checks performed; it does not guarantee anonymity or legal compliance. Cloud services, accounts and native mobile apps are outside the initial scope.
