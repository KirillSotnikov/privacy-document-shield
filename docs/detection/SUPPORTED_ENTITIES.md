# Supported entities

> Generated from `src/modules/detection/catalog.ts` and the recognizer registry by
> `tests/unit/catalog.test.ts` (`UPDATE_DETECTION_DOCS=1 npx vitest run --project unit tests/unit/catalog.test.ts`).
> Do not edit by hand.

Totals: **135 implemented**, 7 experimental, 20 manual-only, 5 deferred.

Of the implemented entities, 67 are detected **only when a field label is present** ("label only" below: e.g. `Employee ID: …`). They share one generic, unit-tested label–value mechanism; most of them have no entity-specific test and are not individually measured in the benchmark. The remaining 68 have their own pattern, validator, visual decoder or search path.

Status meanings:

- **implemented** — automatic detection with unit tests; quality measured in the benchmark where the synthetic corpus covers it (see BENCHMARK_RESULTS.md).
- **experimental** — automatic but not quality-gated; never pre-selected.
- **manual** — no automatic detection: use Find text or draw a redaction.
- **deferred** — not available in this version (see MODEL_EVALUATION.md).

Detection confirms a *format* (and a checksum where one exists). It never proves that an identifier is genuine, issued or belongs to the person on the page, and a missed entity is always possible.

## Personal details

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Name (`PERSON_NAME`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary); honorific + capitalised words Limits: Names in running text without a label or honorific are not detected (no NER). | `layout.label-value`, `personal.honorific-name` |
| First name (`FIRST_NAME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Last name (`LAST_NAME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Middle name (`MIDDLE_NAME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Maiden name (`MAIDEN_NAME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Alias (`ALIAS`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Date of birth (`DATE_OF_BIRTH`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary); calendar-validated date | `layout.label-value`, `personal.date` |
| Date (`DATE`) | implemented | pattern | Listed, not pre-selected | Date pattern, calendar-validated (no label) Limits: Unlabelled dates are listed but not pre-selected. | `personal.date` |
| Age (`AGE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Place of birth (`PLACE_OF_BIRTH`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Citizenship (`CITIZENSHIP`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Nationality (`NATIONALITY`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Gender (`GENDER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) (explicit field values only; never inferred) | `layout.label-value` |
| Marital status (`MARITAL_STATUS`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Family member name (`FAMILY_MEMBER_NAME`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `personal.honorific-name` |
| Emergency contact (`EMERGENCY_CONTACT`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `contact.phone-nanp`, `contact.phone-intl` |
| Religious information (`RELIGIOUS_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Political information (`POLITICAL_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Trade union information (`TRADE_UNION_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Ethnic information (`ETHNIC_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Sexual orientation information (`SEXUAL_ORIENTATION_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Minor's information (`MINOR_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Private communication (`PRIVATE_COMMUNICATION`) | manual | none | — | Find & Redact or manual box | — |
| Criminal record information (`CRIMINAL_RECORD_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |

## Contact information

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Email address (`EMAIL_ADDRESS`) | implemented | pattern | Selected (high + medium) | Pattern + structural checks; split-token repair | `contact.email`, `contact.email-ocr-spaced` |
| Phone number (`PHONE_NUMBER`) | implemented | pattern | Selected (high + medium) | NANP formatted pattern; international +CC pattern; label Limits: Unformatted digit runs only with a phone label. | `layout.label-value`, `contact.phone-nanp`, `contact.phone-intl` |
| Fax number (`FAX_NUMBER`) | implemented | pattern | Selected (high + medium) | Phone pattern + fax label | `layout.label-value`, `contact.phone-nanp`, `contact.phone-intl` |
| Street address (`STREET_ADDRESS`) | implemented | pattern | Selected (high + medium) | US-style street pattern (+ city/state/ZIP line); address labels Limits: Unlabelled non-US addresses are not detected. | `contact.street-address-us`, `contact.city-state-zip-us` |
| Home address (`HOME_ADDRESS`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary); multi-line continuation | `layout.label-value`, `contact.street-address-us`, `contact.city-state-zip-us` |
| Work address (`WORK_ADDRESS`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary); multi-line continuation | `layout.label-value`, `contact.street-address-us`, `contact.city-state-zip-us` |
| Mailing address (`MAILING_ADDRESS`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary); multi-line continuation | `layout.label-value`, `contact.street-address-us`, `contact.city-state-zip-us` |
| Apartment number (`APARTMENT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Postal code (`POSTAL_CODE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| City (`CITY`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) (cities in running text are not flagged) | `layout.label-value` |
| State or region (`STATE_REGION`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Country (`COUNTRY`) | implemented | label only | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value` |
| GPS coordinates (`GPS_COORDINATES`) | implemented | pattern | Selected (high + medium) | Decimal lat/long pair with range checks; label | `layout.label-value`, `contact.gps-decimal`, `contact.gps-dms` |
| Username (`USERNAME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Social media handle (`SOCIAL_MEDIA_HANDLE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Personal website (`PERSONAL_URL`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |

## Government identifiers

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Passport number (`PASSPORT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary); MRZ document number Limits: Covers US/UK/CA/PL/UA passport numbers when labelled; unlabelled numbers are not flagged. | `layout.label-value` |
| National ID number (`NATIONAL_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Driver's licence number (`DRIVER_LICENSE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) Limits: State formats vary; label required. | `layout.label-value` |
| Residence permit number (`RESIDENCE_PERMIT`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Visa number (`VISA_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Work permit number (`WORK_PERMIT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Birth certificate number (`BIRTH_CERTIFICATE_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Marriage certificate number (`MARRIAGE_CERTIFICATE_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Military ID (`MILITARY_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Machine-readable zone (MRZ) (`MRZ`) | implemented | pattern | Selected (high + medium) | ICAO 9303 TD1/TD2/TD3 structure + check digits | `intl.mrz` |
| US Social Security number (`US_SSN`) | implemented | pattern | Selected (high + medium) | Pattern + SSA structural rules; label Countries: US. | `layout.label-value`, `us.ssn` |
| US ITIN (`US_ITIN`) | implemented | pattern | Selected (high + medium) | Pattern + IRS group ranges Countries: US. | `layout.label-value`, `us.itin` |
| US EIN (`US_EIN`) | implemented | pattern | Selected (high + medium) | Pattern + IRS prefix list; label for high confidence Countries: US. | `layout.label-value`, `us.ein` |
| USCIS A-Number (`US_A_NUMBER`) | implemented | pattern | Selected (high + medium) | A + 8–9 digits; label Countries: US. | `layout.label-value`, `us.a-number` |
| USCIS receipt number (`USCIS_RECEIPT_NUMBER`) | implemented | pattern | Selected (high + medium) | Service-centre prefix + 10 digits Countries: US. | `layout.label-value`, `us.uscis-receipt` |
| USCIS online account number (`USCIS_ONLINE_ACCOUNT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) Countries: US. | `layout.label-value` |
| I-94 number (`US_I94_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) Countries: US. | `layout.label-value` |
| Ukrainian tax number (RNOKPP) (`UA_TAX_ID`) | implemented | pattern | Selected (high + medium) | 10 digits + checksum; label for high confidence Countries: UA. | `layout.label-value`, `ua.rnokpp` |
| Ukrainian UNZR (`UA_UNZR`) | implemented | pattern | Selected (high + medium) | YYYYMMDD-NNNNC + check digit Countries: UA. | `layout.label-value`, `ua.unzr` |
| Ukrainian ID card number (`UA_ID_CARD_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) Countries: UA. | `layout.label-value` |
| PESEL (`PL_PESEL`) | implemented | pattern | Selected (high + medium) | 11 digits + checksum + birth-date encoding; label for high confidence Countries: PL. | `layout.label-value`, `pl.pesel` |
| NIP (Polish tax ID) (`PL_NIP`) | implemented | pattern | Selected (high + medium) | 10 digits + checksum; label for high confidence Countries: PL. | `layout.label-value`, `pl.nip` |
| REGON (`PL_REGON`) | implemented | pattern | Selected (high + medium) | 9/14 digits + checksum; label required Countries: PL. | `layout.label-value`, `pl.regon` |
| Polish ID card number (`PL_ID_CARD_NUMBER`) | implemented | pattern | Selected (high + medium) | 3 letters + 6 digits + check digit Countries: PL. | `layout.label-value`, `pl.id-card` |
| Canadian SIN (`CA_SIN`) | implemented | pattern | Selected (high + medium) | 9 digits + Luhn; label for high confidence Countries: CA. | `layout.label-value`, `ca.sin` |
| UK National Insurance number (`UK_NINO`) | implemented | pattern | Selected (high + medium) | HMRC prefix rules + suffix Countries: GB. | `layout.label-value`, `uk.nino` |
| German tax ID (IdNr) (`DE_TAX_ID`) | implemented | pattern | Selected (high + medium) | 11 digits, repetition rule + ISO 7064 MOD 11,10; label for high confidence Countries: DE. | `layout.label-value`, `de.steuer-id` |
| Immigration status (`IMMIGRATION_STATUS`) | manual | none | — | Find & Redact or manual box | — |

## Financial information

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Card number (`CREDIT_CARD_NUMBER`) | implemented | pattern | Selected (high + medium) | Pattern + Luhn + issuer prefix | `layout.label-value`, `fin.payment-card` |
| Card security code (`CARD_SECURITY_CODE`) 🔒 | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Card expiry date (`CARD_EXPIRATION_DATE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Bank account number (`BANK_ACCOUNT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| IBAN (`IBAN`) | implemented | pattern | Selected (high + medium) | Country length table + ISO 13616 mod-97 | `layout.label-value`, `fin.iban` |
| SWIFT/BIC code (`SWIFT_BIC`) | implemented | pattern | Selected (high + medium) | ISO 9362 structure + label (required) | `layout.label-value`, `fin.bic` |
| US routing number (`US_ROUTING_NUMBER`) | implemented | pattern | Selected (high + medium) | ABA checksum + label (required) Countries: US. | `layout.label-value`, `us.aba-routing` |
| Transaction ID (`TRANSACTION_ID`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `net.uuid` |
| Loan account number (`LOAN_ACCOUNT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Insurance policy number (`INSURANCE_POLICY_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Salary (`SALARY`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) (amounts without a salary label are not flagged) | `layout.label-value` |
| Income (`ANNUAL_INCOME`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Account balance (`ACCOUNT_BALANCE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Tax amount (`TAX_AMOUNT`) | implemented | label only | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value` |
| Debt amount (`DEBT_AMOUNT`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Credit score (`CREDIT_SCORE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary); range 300–900 | `layout.label-value` |
| Asset value (`ASSET_VALUE`) | implemented | label only | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value` |
| Crypto wallet address (`CRYPTO_WALLET_ADDRESS`) | implemented | pattern | Listed, not pre-selected | Bech32 checksum (bc1…); 0x… / legacy formats with label | `layout.label-value`, `fin.btc-bech32`, `fin.eth-address`, `fin.btc-base58` |
| Crypto private key (`CRYPTO_PRIVATE_KEY`) 🔒 | implemented | pattern | Selected (high + medium) | Label + key format | `layout.label-value`, `fin.crypto-wif` |
| Wallet recovery phrase (`CRYPTO_SEED_PHRASE`) 🔒 | experimental | label only | Listed, not pre-selected | Label + 12/24 lowercase words Limits: No BIP-39 word-list validation. | `layout.label-value` |

## Medical information

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Patient name (`PATIENT_NAME`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `personal.honorific-name` |
| Patient ID (`PATIENT_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Medical record number (`MEDICAL_RECORD_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Health insurance ID (`HEALTH_INSURANCE_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Diagnosis code (ICD-10) (`ICD_CODE`) | implemented | label only | Selected (high + medium) | ICD-10 format + label (required) | `layout.label-value` |
| Blood type (`BLOOD_TYPE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary); ABO/Rh values | `layout.label-value` |
| Appointment date (`MEDICAL_APPOINTMENT_DATE`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `personal.date` |
| Diagnosis (`MEDICAL_DIAGNOSIS`) | experimental | label only | Listed, not pre-selected | Label + free text Limits: Only explicitly labelled fields; no medical language understanding. | `layout.label-value` |
| Medication (`MEDICATION`) | experimental | label only | Listed, not pre-selected | Label + free text | `layout.label-value` |
| Dosage (`MEDICATION_DOSAGE`) | experimental | label only | Listed, not pre-selected | Label + dose pattern | `layout.label-value` |
| Lab result (`LAB_RESULT`) | manual | none | — | Find & Redact or manual box | — |
| Treatment information (`TREATMENT_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Disability information (`DISABILITY_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |
| Genetic information (`GENETIC_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |

## Employment and education

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Employee ID (`EMPLOYEE_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Student ID (`STUDENT_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Employment date (`EMPLOYMENT_DATE`) | implemented | pattern | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value`, `personal.date` |
| Employment contract ID (`EMPLOYMENT_CONTRACT_ID`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| GPA (`GPA`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Diploma number (`DIPLOMA_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Certificate number (`CERTIFICATE_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Employer (`EMPLOYER`) | experimental | label only | Listed, not pre-selected | Label + free text | `layout.label-value` |
| Job title (`JOB_TITLE`) | experimental | label only | Listed, not pre-selected | Label + free text | `layout.label-value` |
| School or university (`EDUCATIONAL_INSTITUTION`) | experimental | label only | Listed, not pre-selected | Label + free text | `layout.label-value` |
| Academic grade (`ACADEMIC_GRADE`) | manual | none | — | Find & Redact or manual box | — |
| Performance review (`PERFORMANCE_REVIEW_INFORMATION`) | manual | none | — | Find & Redact or manual box | — |

## Digital credentials and network

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| IPv4 address (`IPV4_ADDRESS`) | implemented | pattern | Listed, not pre-selected | Dotted quad with octet validation; context | `net.ipv4` |
| IPv6 address (`IPV6_ADDRESS`) | implemented | pattern | Listed, not pre-selected | RFC 4291 text forms with structural validation | `net.ipv6` |
| MAC address (`MAC_ADDRESS`) | implemented | pattern | Listed, not pre-selected | Colon/dash/dot forms | `net.mac` |
| UUID (`UUID`) | implemented | pattern | Listed, not pre-selected | RFC 9562 text form | `net.uuid` |
| IMEI (`IMEI`) | implemented | pattern | Selected (high + medium) | 15 digits + Luhn + label | `layout.label-value`, `device.imei` |
| IMSI (`IMSI`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Device serial number (`DEVICE_SERIAL_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Password (`PASSWORD`) 🔒 | implemented | pattern | Selected (high + medium) | Label (form or key=value) | `layout.label-value`, `secret.url-credentials`, `secret.key-value` |
| PIN (`PIN_CODE`) 🔒 | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| One-time code (`OTP_CODE`) 🔒 | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Recovery code (`MFA_RECOVERY_CODE`) 🔒 | implemented | label only | Selected (high + medium) | Label + code list | `layout.label-value` |
| API key (`API_KEY`) 🔒 | implemented | pattern | Selected (high + medium) | Provider formats (AWS, GitHub, GitLab, OpenAI, Anthropic, Stripe, Slack, Google, npm, SendGrid, Twilio, …); key=value with entropy | `layout.label-value`, `secret.aws-access-key`, `secret.openai`, `secret.anthropic`, `secret.stripe`, `secret.slack-webhook`, `secret.google-api`, `secret.sendgrid`, `secret.twilio`, `secret.key-value`, `net.uuid` |
| Access token (`ACCESS_TOKEN`) 🔒 | implemented | pattern | Selected (high + medium) | Provider formats; token labels; URL token parameters | `layout.label-value`, `secret.github`, `secret.github-fine-grained`, `secret.gitlab`, `secret.slack`, `secret.npm`, `secret.telegram-bot`, `secret.bearer`, `secret.key-value`, `net.uuid` |
| Refresh token (`REFRESH_TOKEN`) 🔒 | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `secret.key-value` |
| JSON Web Token (`JWT_TOKEN`) 🔒 | implemented | pattern | Selected (high + medium) | Three base64url parts; header decodes to JSON with "alg" | `secret.jwt`, `secret.key-value` |
| Session ID (`SESSION_ID`) 🔒 | implemented | pattern | Selected (high + medium) | Label / cookie name | `layout.label-value`, `secret.session-cookie`, `net.uuid` |
| Authentication cookie (`AUTH_COOKIE`) 🔒 | implemented | pattern | Selected (high + medium) | Cookie header with session-like names | `secret.cookie-header` |
| Authorization header (`AUTHORIZATION_HEADER`) 🔒 | implemented | pattern | Selected (high + medium) | Bearer / Basic credentials | `secret.authorization-header` |
| SSH private key (`SSH_PRIVATE_KEY`) 🔒 | implemented | pattern | Selected (high + medium) | BEGIN/END OPENSSH PRIVATE KEY block (whole block) | `secret.private-key-block` |
| Private key (`PEM_PRIVATE_KEY`) 🔒 | implemented | pattern | Selected (high + medium) | BEGIN/END … PRIVATE KEY block (whole block) | `secret.private-key-block` |
| Connection string with credentials (`DATABASE_CONNECTION_STRING`) 🔒 | implemented | pattern | Selected (high + medium) | scheme://user:password@host; key=value connection strings | `secret.connection-string` |
| Internal URL (`INTERNAL_URL`) | implemented | pattern | Selected (high + medium) | URL with private/internal host | `net.internal-url` |
| Internal hostname (`INTERNAL_HOSTNAME`) | implemented | pattern | Listed, not pre-selected | *.internal/.corp/.local/.lan/.intranet hostnames | `net.internal-hostname` |
| Cloud resource identifier (`INFRASTRUCTURE_IDENTIFIER`) | implemented | pattern | Listed, not pre-selected | AWS ARN with account ID; account-ID labels | `layout.label-value`, `net.uuid`, `infra.aws-arn` |

## Business and legal

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Contract number (`CONTRACT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Court case number (`COURT_CASE_NUMBER`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `legal.us-docket` |
| Customer ID (`CUSTOMER_ID`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `net.uuid` |
| Customer name (`CUSTOMER_NAME`) | implemented | pattern | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value`, `personal.honorific-name` |
| Invoice number (`INVOICE_NUMBER`) | implemented | label only | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value` |
| Order number (`ORDER_NUMBER`) | implemented | label only | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value` |
| Confidentiality marking (`CONFIDENTIAL_MARKING`) | implemented | pattern | Listed, not pre-selected | Marking phrases (e.g. "Strictly confidential") | `legal.confidential-marking` |
| Contract party (`CONTRACT_PARTY`) | manual | none | — | Find & Redact or manual box | — |
| Confidential pricing (`CONFIDENTIAL_PRICING`) | manual | none | — | Find & Redact or manual box | — |
| Internal document ID (`INTERNAL_DOCUMENT_IDENTIFIER`) | manual | none | — | Find & Redact or manual box | — |
| Source code (`SOURCE_CODE`) | manual | none | — | Find & Redact or manual box | — |
| IP reference (`INTELLECTUAL_PROPERTY_REFERENCE`) | manual | none | — | Find & Redact or manual box | — |

## Travel and vehicles

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Vehicle identification number (`VIN`) | implemented | pattern | Selected (high + medium) | 17 chars, ISO 3779 alphabet + check digit; label | `layout.label-value`, `transport.vin` |
| Licence plate (`LICENSE_PLATE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Booking reference (`BOOKING_REFERENCE`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Ticket number (`TICKET_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Loyalty number (`LOYALTY_ACCOUNT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Travel document number (`TRAVEL_DOCUMENT_NUMBER`) | implemented | label only | Selected (high + medium) | Label–value (layout + label dictionary) | `layout.label-value` |
| Travel date (`TRAVEL_DATE`) | implemented | pattern | Listed, not pre-selected | Label–value (layout + label dictionary) | `layout.label-value`, `personal.date` |

## QR codes and barcodes

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| QR code (`QR_CODE`) | implemented | visual | Selected (high + medium) | Local zxing-cpp (WASM) reader; whole code region | `visual.zxing` |
| Barcode (`BARCODE`) | implemented | visual | Selected (high + medium) | Local zxing-cpp reader (1D formats) | `visual.zxing` |
| PDF417 barcode (`PDF417_BARCODE`) | implemented | visual | Selected (high + medium) | Local zxing-cpp reader | `visual.zxing` |
| Data Matrix code (`DATA_MATRIX`) | implemented | visual | Selected (high + medium) | Local zxing-cpp reader | `visual.zxing` |
| Face (`FACE`) | deferred | none | — | Not available; draw a box Limits: No local face-detection model is bundled. | — |
| ID photo (`ID_PHOTO`) | deferred | none | — | Not available; draw a box | — |
| Signature (`HANDWRITTEN_SIGNATURE`) | deferred | none | — | Not available; draw a box | — |
| Stamp (`STAMP`) | deferred | none | — | Not available; draw a box | — |
| Handwriting (`HANDWRITTEN_TEXT`) | deferred | none | — | Not available; draw a box | — |

## Found with search

| Entity | Status | Basis | Default selection | How it is detected | Recognizers |
|---|---|---|---|---|---|
| Found text (`CUSTOM_TEXT`) | implemented | search | Selected (high + medium) | Find & Redact (user search) | `custom.search` |

🔒 = treated as a secret: the value is masked in the panel until you choose to show it.
