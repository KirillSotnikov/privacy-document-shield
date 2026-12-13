/**
 * Field-label dictionary (English first; Polish, German and Ukrainian labels
 * for the region packs). Contains only generic field captions — no personal
 * data. Provenance: written for this project from common form vocabulary;
 * see docs/detection/RECOGNIZER_REFERENCES.md §Dictionaries.
 *
 * `entity: null` marks labels that are NOT sensitive (e.g. "Company name") so
 * they win over a shorter sensitive phrase ("name") by longest-match.
 */
import type { EntityType } from '../catalog';

export type ValueKind =
  | 'name'
  | 'date'
  | 'address'
  | 'short-text'
  | 'free-text'
  | 'id'
  | 'digits'
  | 'money'
  | 'secret'
  | 'code'
  | 'phone'
  | 'url'
  | 'handle'
  | 'number'
  | 'blood'
  | 'expiry'
  | 'postal'
  | 'plate'
  | 'booking'
  | 'icd'
  | 'dose'
  | 'words';

export interface LabelEntry {
  entity: EntityType | null;
  kind: ValueKind;
  phrases: string[];
  /** Optional numeric bounds or digit counts for 'digits'/'number'. */
  min?: number;
  max?: number;
}

const L = (entity: EntityType | null, kind: ValueKind, phrases: string[], extra: Partial<LabelEntry> = {}): LabelEntry => ({
  entity,
  kind,
  phrases,
  ...extra,
});

export const LABELS: LabelEntry[] = [
  // ---- non-sensitive captions that must not be read as personal fields ----
  L(null, 'short-text', [
    'company name', 'business name', 'file name', 'filename', 'product name', 'project name', 'document name', 'item name',
    'brand name', 'bank name', 'branch name', 'event name', 'course name', 'plan name', 'model name', 'host name', 'domain name',
    'date', 'invoice date', 'issue date', 'date issued', 'due date', 'order date', 'statement date', 'payment date', 'print date',
    'effective date', 'report date', 'date of issue', 'date of service', 'transaction date', 'posting date', 'delivery date',
    'subject', 'reference', 'description', 'total', 'subtotal', 'amount due', 'price', 'unit price', 'quantity', 'page',
    'version', 'build', 'status', 'type', 'category', 'department', 'nazwa firmy', 'firma',
  ]),

  // ---- personal ----
  L('PERSON_NAME', 'name', [
    'name', 'full name', 'legal name', 'applicant', 'applicant name', 'tenant', 'tenant name', 'name of applicant', 'insured name',
    'policyholder', 'policy holder', 'account holder', 'account name', 'cardholder', 'cardholder name', 'card holder', 'name on card',
    'beneficiary', 'beneficiary name', 'payee', 'recipient', 'recipient name', 'sender name', 'signed by', 'signature of',
    'guarantor', 'co-applicant', 'borrower', 'borrower name', 'landlord', 'owner name', 'contact name', 'contact person',
    'holder', 'surname, given names', 'imie i nazwisko', 'name und vorname', "прізвище, ім'я", 'піб',
  ]),
  L('FIRST_NAME', 'name', ['first name', 'given name', 'given names', 'forename', 'imie', 'vorname', "ім'я"]),
  L('LAST_NAME', 'name', ['last name', 'surname', 'family name', 'nazwisko', 'nachname', 'familienname', 'прізвище']),
  L('MIDDLE_NAME', 'name', ['middle name', 'middle names', 'drugie imie', 'по батькові']),
  L('MAIDEN_NAME', 'name', ['maiden name', 'birth name', 'name at birth', 'nazwisko rodowe', 'geburtsname']),
  L('ALIAS', 'name', ['alias', 'aka', 'also known as', 'other names', 'preferred name', 'nickname']),
  L('DATE_OF_BIRTH', 'date', ['date of birth', 'birth date', 'birthdate', 'dob', 'd.o.b', 'd o b', 'born', 'born on', 'data urodzenia', 'geburtsdatum', 'дата народження']),
  L('AGE', 'number', ['age', 'wiek', 'alter', 'вік'], { min: 0, max: 130 }),
  L('PLACE_OF_BIRTH', 'short-text', ['place of birth', 'birthplace', 'city of birth', 'country of birth', 'miejsce urodzenia', 'geburtsort', 'місце народження']),
  L('CITIZENSHIP', 'short-text', ['citizenship', 'obywatelstwo', 'staatsangehorigkeit', 'громадянство']),
  L('NATIONALITY', 'short-text', ['nationality', 'narodowosc', 'nationalitat']),
  L('GENDER', 'short-text', ['gender', 'sex', 'plec', 'geschlecht', 'стать']),
  L('MARITAL_STATUS', 'short-text', ['marital status', 'civil status', 'stan cywilny', 'familienstand', 'сімейний стан']),
  L('FAMILY_MEMBER_NAME', 'name', [
    'spouse', 'spouse name', "spouse's name", 'husband', 'wife', 'partner name', "father's name", 'father name', "mother's name",
    'mother name', "mother's maiden name", 'child name', "child's name", 'dependent name', 'dependant name', 'next of kin',
  ]),
  L('EMERGENCY_CONTACT', 'name', ['emergency contact', 'emergency contact name', 'in case of emergency', 'ice contact']),

  // ---- contact ----
  L('PHONE_NUMBER', 'phone', ['phone', 'telephone', 'tel', 'mobile', 'cell', 'cell phone', 'mobile phone', 'home phone', 'work phone', 'contact number', 'phone number', 'telefon', 'nr telefonu', 'handy', 'телефон']),
  L('FAX_NUMBER', 'phone', ['fax', 'fax number', 'facsimile', 'faks']),
  L('HOME_ADDRESS', 'address', ['address', 'home address', 'residential address', 'current address', 'permanent address', 'street address', 'previous address', 'adres', 'adres zamieszkania', 'anschrift', 'wohnadresse', 'адреса']),
  L('WORK_ADDRESS', 'address', ['work address', 'business address', 'office address', 'employer address']),
  L('MAILING_ADDRESS', 'address', ['mailing address', 'postal address', 'correspondence address', 'billing address', 'shipping address', 'adres korespondencyjny']),
  L('APARTMENT_NUMBER', 'id', ['apartment', 'apt', 'unit', 'suite', 'flat', 'nr mieszkania'], { min: 1 }),
  L('POSTAL_CODE', 'postal', ['zip', 'zip code', 'postal code', 'postcode', 'kod pocztowy', 'plz', 'postleitzahl', 'поштовий індекс']),
  L('CITY', 'short-text', ['city', 'town', 'city/town', 'miasto', 'miejscowosc', 'stadt', 'ort', 'місто']),
  L('STATE_REGION', 'short-text', ['state', 'province', 'region', 'county', 'wojewodztwo', 'bundesland', 'область']),
  L('COUNTRY', 'short-text', ['country', 'country of residence', 'kraj', 'land', 'країна']),
  L('GPS_COORDINATES', 'short-text', ['gps', 'coordinates', 'location coordinates', 'lat/long', 'latitude/longitude', 'geo']),
  L('USERNAME', 'handle', ['username', 'user name', 'user id', 'userid', 'login', 'login id', 'account id', 'user', 'nazwa uzytkownika', 'benutzername', 'логін']),
  L('SOCIAL_MEDIA_HANDLE', 'handle', ['twitter', 'x handle', 'instagram', 'telegram', 'tiktok', 'facebook', 'linkedin', 'github', 'social media', 'handle', 'skype']),
  L('PERSONAL_URL', 'url', ['website', 'personal website', 'homepage', 'home page', 'portfolio', 'blog']),

  // ---- government ----
  L('PASSPORT_NUMBER', 'id', ['passport', 'passport no', 'passport number', 'passport #', 'numer paszportu', 'nr paszportu', 'reisepass', 'reisepassnummer', 'паспорт', 'номер паспорта'], { min: 6, max: 9 }),
  L('NATIONAL_ID', 'id', ['national id', 'national identification number', 'national identity number', 'id number', 'id no', 'identity number', 'identity card', 'id card', 'personal id', 'personal number', 'personal identification number', 'personalausweis', 'ausweisnummer']),
  L('DRIVER_LICENSE', 'id', ["driver's license", 'drivers license', 'driver license', "driver's licence", 'driving licence', 'driving license', 'dl', 'dl number', 'license number', 'licence number', 'prawo jazdy', 'nr prawa jazdy', 'fuhrerschein']),
  L('RESIDENCE_PERMIT', 'id', ['residence permit', 'residence card', 'permit number', 'karta pobytu', 'aufenthaltstitel', 'посвідка на проживання']),
  L('VISA_NUMBER', 'id', ['visa', 'visa number', 'visa no', 'visa foil']),
  L('WORK_PERMIT_NUMBER', 'id', ['work permit', 'work permit number', 'ead card number', 'ead number', 'zezwolenie na prace']),
  L('BIRTH_CERTIFICATE_NUMBER', 'id', ['birth certificate', 'birth certificate number', 'akt urodzenia']),
  L('MARRIAGE_CERTIFICATE_NUMBER', 'id', ['marriage certificate', 'marriage certificate number', 'akt malzenstwa']),
  L('MILITARY_ID', 'id', ['military id', 'service number', 'dod id', 'military service number']),
  L('US_SSN', 'digits', ['ssn', 'social security', 'social security number', 'social security no', 'soc sec no', 'ss#', 'ss number'], { min: 9, max: 9 }),
  L('US_ITIN', 'digits', ['itin', 'individual taxpayer identification number'], { min: 9, max: 9 }),
  L('US_EIN', 'digits', ['ein', 'employer identification number', 'federal tax id', 'fein', 'employer id'], { min: 9, max: 9 }),
  L('US_A_NUMBER', 'id', ['a-number', 'a number', 'alien number', 'alien registration number', 'uscis number', 'a#'], { min: 8, max: 10 }),
  L('USCIS_RECEIPT_NUMBER', 'id', ['receipt number', 'receipt #', 'case number uscis', 'uscis receipt']),
  L('USCIS_ONLINE_ACCOUNT_NUMBER', 'digits', ['uscis online account number', 'online account number'], { min: 12, max: 12 }),
  L('US_I94_NUMBER', 'id', ['i-94', 'i-94 number', 'i94', 'admission number', 'i-94 record number'], { min: 11, max: 11 }),
  L('UA_TAX_ID', 'digits', ['rnokpp', 'rnokpp number', 'ipn', 'individual tax number', 'tax number', 'рнокпп', 'іпн', 'податковий номер', 'ідентифікаційний номер'], { min: 10, max: 10 }),
  L('UA_UNZR', 'id', ['unzr', 'record number', 'унзр', 'запис №']),
  L('UA_ID_CARD_NUMBER', 'digits', ['id card number', 'document number', 'номер документа'], { min: 9, max: 9 }),
  L('PL_PESEL', 'digits', ['pesel', 'nr pesel', 'numer pesel'], { min: 11, max: 11 }),
  L('PL_NIP', 'digits', ['nip', 'tax id nip', 'numer nip', 'nr nip'], { min: 10, max: 10 }),
  L('PL_REGON', 'digits', ['regon', 'nr regon', 'numer regon'], { min: 9, max: 14 }),
  L('PL_ID_CARD_NUMBER', 'id', ['dowod osobisty', 'nr dowodu', 'seria i numer dowodu', 'numer dowodu osobistego', 'id card no'], { min: 9, max: 9 }),
  L('CA_SIN', 'digits', ['sin', 'social insurance number', 'social insurance no', 'nas'], { min: 9, max: 9 }),
  L('UK_NINO', 'id', ['national insurance number', 'national insurance no', 'ni number', 'nino', 'ni no']),
  L('DE_TAX_ID', 'digits', ['steuer-id', 'steuerid', 'steuer id', 'steueridentifikationsnummer', 'identifikationsnummer', 'idnr', 'tax id (de)', 'german tax id'], { min: 11, max: 11 }),
  L(null, 'id', ['tax id', 'tin', 'taxpayer id', 'tax identification number']),

  // ---- financial ----
  L('CREDIT_CARD_NUMBER', 'digits', ['card number', 'credit card', 'credit card number', 'debit card', 'card no', 'pan', 'numer karty', 'kartennummer'], { min: 13, max: 19 }),
  L('CARD_SECURITY_CODE', 'code', ['cvv', 'cvc', 'cvv2', 'cvc2', 'security code', 'card security code', 'csc'], { min: 3, max: 4 }),
  L('CARD_EXPIRATION_DATE', 'expiry', ['exp', 'exp date', 'expiry', 'expiry date', 'expiration', 'expiration date', 'valid thru', 'valid through', 'good thru', 'expires', 'data waznosci']),
  L('BANK_ACCOUNT_NUMBER', 'digits', ['account number', 'account no', 'acct', 'acct no', 'acct number', 'bank account', 'bank account number', 'checking account', 'savings account', 'account #', 'numer konta', 'nr rachunku', 'numer rachunku', 'kontonummer', 'номер рахунку'], { min: 6, max: 20 }),
  L('IBAN', 'id', ['iban', 'iban number']),
  L('SWIFT_BIC', 'id', ['swift', 'bic', 'swift/bic', 'swift code', 'bic code', 'swift bic']),
  L('US_ROUTING_NUMBER', 'digits', ['routing number', 'routing no', 'routing #', 'aba', 'aba number', 'aba routing number', 'rtn', 'routing transit number'], { min: 9, max: 9 }),
  L('TRANSACTION_ID', 'id', ['transaction id', 'transaction number', 'transaction ref', 'payment reference', 'txn id', 'transfer reference', 'confirmation number']),
  L('LOAN_ACCOUNT_NUMBER', 'id', ['loan number', 'loan account', 'loan account number', 'mortgage number', 'mortgage account']),
  L('INSURANCE_POLICY_NUMBER', 'id', ['policy number', 'policy no', 'policy #', 'insurance policy', 'numer polisy']),
  L('SALARY', 'money', ['salary', 'annual salary', 'base salary', 'base pay', 'gross pay', 'net pay', 'monthly salary', 'hourly rate', 'wage', 'wages', 'compensation', 'wynagrodzenie', 'gehalt']),
  L('ANNUAL_INCOME', 'money', ['income', 'annual income', 'monthly income', 'household income', 'gross income', 'total income', 'dochod', 'einkommen']),
  L('ACCOUNT_BALANCE', 'money', ['balance', 'account balance', 'available balance', 'current balance', 'ending balance', 'closing balance', 'opening balance', 'saldo']),
  L('TAX_AMOUNT', 'money', ['tax owed', 'tax due', 'tax paid', 'federal tax withheld', 'income tax', 'refund amount']),
  L('DEBT_AMOUNT', 'money', ['debt', 'outstanding debt', 'amount owed', 'outstanding balance', 'loan balance', 'total debt']),
  L('CREDIT_SCORE', 'number', ['credit score', 'fico score', 'fico', 'credit rating score'], { min: 300, max: 900 }),
  L('ASSET_VALUE', 'money', ['net worth', 'total assets', 'asset value', 'property value', 'portfolio value']),
  L('CRYPTO_WALLET_ADDRESS', 'id', ['wallet', 'wallet address', 'btc address', 'bitcoin address', 'eth address', 'ethereum address', 'crypto address', 'deposit address']),
  L('CRYPTO_PRIVATE_KEY', 'secret', ['wallet private key', 'btc private key', 'eth private key', 'wif']),
  L('CRYPTO_SEED_PHRASE', 'words', ['seed phrase', 'recovery phrase', 'mnemonic', 'secret recovery phrase', 'backup phrase']),

  // ---- medical ----
  L('PATIENT_NAME', 'name', ['patient', 'patient name', 'name of patient', 'pacjent', 'patient/in']),
  L('PATIENT_ID', 'id', ['patient id', 'patient number', 'patient no', 'patient #']),
  L('MEDICAL_RECORD_NUMBER', 'id', ['mrn', 'medical record number', 'medical record no', 'chart number', 'record number mrn']),
  L('HEALTH_INSURANCE_ID', 'id', ['member id', 'member number', 'subscriber id', 'insurance id', 'health insurance id', 'medicare number', 'medicaid number', 'group number', 'nr ubezpieczenia', 'versichertennummer']),
  L('ICD_CODE', 'icd', ['icd', 'icd-10', 'icd10', 'icd code', 'diagnosis code', 'dx code']),
  L('BLOOD_TYPE', 'blood', ['blood type', 'blood group', 'grupa krwi', 'blutgruppe']),
  L('MEDICAL_APPOINTMENT_DATE', 'date', ['appointment', 'appointment date', 'visit date', 'date of visit', 'admission date', 'discharge date', 'next appointment']),
  L('MEDICAL_DIAGNOSIS', 'free-text', ['diagnosis', 'primary diagnosis', 'condition', 'diagnoza', 'diagnose']),
  L('MEDICATION', 'free-text', ['medication', 'medications', 'prescription', 'prescribed', 'current medications', 'drug', 'leki']),
  L('MEDICATION_DOSAGE', 'dose', ['dosage', 'dose', 'dawkowanie']),

  // ---- employment / education ----
  L('EMPLOYEE_ID', 'id', ['employee id', 'employee number', 'employee no', 'staff id', 'staff number', 'personnel number', 'badge number', 'emp id', 'payroll number', 'personalnummer']),
  L('STUDENT_ID', 'id', ['student id', 'student number', 'student no', 'matriculation number', 'nr albumu', 'matrikelnummer']),
  L('EMPLOYMENT_DATE', 'date', ['start date', 'hire date', 'date of hire', 'date hired', 'employment date', 'termination date', 'end date']),
  L('EMPLOYMENT_CONTRACT_ID', 'id', ['employment contract', 'employment contract number', 'contract id']),
  L('GPA', 'number', ['gpa', 'grade point average', 'cumulative gpa'], { min: 0, max: 5 }),
  L('DIPLOMA_NUMBER', 'id', ['diploma number', 'diploma no', 'nr dyplomu']),
  L('CERTIFICATE_NUMBER', 'id', ['certificate number', 'certificate no', 'license no', 'certification number']),
  L('EMPLOYER', 'short-text', ['employer', 'employer name', 'name of employer', 'current employer', 'company', 'pracodawca', 'arbeitgeber']),
  L('JOB_TITLE', 'short-text', ['job title', 'position', 'occupation', 'title', 'role', 'stanowisko', 'beruf']),
  L('EDUCATIONAL_INSTITUTION', 'short-text', ['school', 'school name', 'university', 'college', 'institution', 'uczelnia', 'hochschule']),

  // ---- digital ----
  L('PASSWORD', 'secret', ['password', 'passwd', 'pwd', 'pass', 'passphrase', 'haslo', 'passwort', 'kennwort', 'пароль', 'temporary password', 'new password', 'wifi password', 'wi-fi password']),
  L('PIN_CODE', 'code', ['pin', 'pin code', 'pin number', 'kod pin'], { min: 4, max: 8 }),
  L('OTP_CODE', 'code', ['verification code', 'one-time code', 'one time code', 'otp', 'security code sent', 'auth code', '2fa code', 'login code', 'kod weryfikacyjny'], { min: 4, max: 8 }),
  L('MFA_RECOVERY_CODE', 'secret', ['recovery code', 'recovery codes', 'backup code', 'backup codes']),
  L('API_KEY', 'secret', ['api key', 'api_key', 'apikey', 'api-key', 'x-api-key', 'secret key', 'secret_key', 'client secret', 'client_secret', 'app secret', 'consumer secret', 'aws_secret_access_key', 'aws secret access key', 'private token', 'private_token', 'secret']),
  L('ACCESS_TOKEN', 'secret', ['access token', 'access_token', 'auth token', 'auth_token', 'bearer token', 'token', 'api token', 'api_token', 'personal access token', 'oauth token']),
  L('REFRESH_TOKEN', 'secret', ['refresh token', 'refresh_token']),
  L('SESSION_ID', 'secret', ['session id', 'session_id', 'sessionid', 'session', 'phpsessid', 'jsessionid', 'sid']),
  L('IMEI', 'digits', ['imei', 'imei number'], { min: 15, max: 15 }),
  L('IMSI', 'digits', ['imsi'], { min: 14, max: 15 }),
  L('DEVICE_SERIAL_NUMBER', 'id', ['serial number', 'serial no', 'serial', 's/n', 'sn', 'device serial', 'numer seryjny', 'seriennummer'], { min: 5 }),
  L('INFRASTRUCTURE_IDENTIFIER', 'digits', ['aws account id', 'aws account', 'account id aws', 'subscription id', 'tenant id', 'project id'], { min: 6, max: 36 }),

  // ---- commercial / legal ----
  L('CONTRACT_NUMBER', 'id', ['contract number', 'contract no', 'agreement number', 'lease number', 'numer umowy', 'vertragsnummer']),
  L('COURT_CASE_NUMBER', 'id', ['case number', 'case no', 'docket number', 'docket no', 'file number', 'sygnatura akt', 'aktenzeichen']),
  L('CUSTOMER_ID', 'id', ['customer id', 'customer number', 'customer no', 'client id', 'client number', 'account id customer', 'member number customer', 'kundennummer', 'numer klienta']),
  L('CUSTOMER_NAME', 'name', ['customer', 'customer name', 'client', 'client name', 'bill to', 'sold to', 'ship to', 'klient', 'kunde']),
  L('INVOICE_NUMBER', 'id', ['invoice number', 'invoice no', 'invoice #', 'invoice', 'numer faktury', 'rechnungsnummer']),
  L('ORDER_NUMBER', 'id', ['order number', 'order no', 'order #', 'order id', 'po number', 'purchase order', 'numer zamowienia', 'bestellnummer']),

  // ---- transport ----
  L('VIN', 'id', ['vin', 'vehicle identification number', 'chassis number', 'vin number'], { min: 17, max: 17 }),
  L('LICENSE_PLATE', 'plate', ['license plate', 'licence plate', 'plate number', 'registration number', 'vehicle registration', 'reg no', 'tag number', 'numer rejestracyjny', 'kennzeichen']),
  L('BOOKING_REFERENCE', 'booking', ['booking reference', 'booking ref', 'booking code', 'confirmation code', 'reservation code', 'reservation number', 'pnr', 'record locator']),
  L('TICKET_NUMBER', 'id', ['ticket number', 'ticket no', 'e-ticket number', 'eticket', 'numer biletu']),
  L('LOYALTY_ACCOUNT_NUMBER', 'id', ['frequent flyer', 'frequent flyer number', 'loyalty number', 'membership number', 'rewards number', 'miles number']),
  L('TRAVEL_DOCUMENT_NUMBER', 'id', ['travel document', 'travel document number', 'document no']),
  L('TRAVEL_DATE', 'date', ['departure date', 'return date', 'travel date', 'arrival date', 'flight date', 'check-in date', 'check-out date']),
];
