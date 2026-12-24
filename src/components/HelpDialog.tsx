import { DEFAULT_LIMITS } from '../modules/intake/limits';
import { Modal } from './Modal';

const MB = DEFAULT_LIMITS.maxFileBytes / 1024 / 1024;
const MP = DEFAULT_LIMITS.maxPagePixels / 1_000_000;

export function HelpDialog(props: { open: boolean; onClose(): void }) {
  return (
    <Modal
      open={props.open}
      title="How Privacy Document Shield works"
      onClose={props.onClose}
      testId="help-dialog"
      footer={
        <button type="button" className="btn btn-primary" onClick={props.onClose}>
          Close
        </button>
      }
    >
      <ol className="help-steps">
        <li>
          <strong>Open a document.</strong> PDF, PNG or JPEG. The file is read in this browser tab only — it is never
          uploaded, and nothing is stored after you close the tab.
        </li>
        <li>
          <strong>Automatic scan.</strong> Every page is read with on-device text recognition. Email addresses,
          formatted US phone numbers and calendar dates are suggested for redaction.
        </li>
        <li>
          <strong>Review.</strong> Suggestions start selected. Untick anything that should stay visible, and use{' '}
          <em>Add redaction</em> to draw boxes over anything that was missed (names, addresses, signatures…).
        </li>
        <li>
          <strong>Confirm and export.</strong> After you confirm, a brand-new PDF is generated from page images with
          the selected areas painted black. The file is checked automatically and only then downloaded.
        </li>
      </ol>
      <h3 className="help-h">Supported files</h3>
      <ul className="help-list" data-testid="help-files">
        <li>PDF, PNG and JPEG, up to {MB} MB.</li>
        <li>PDFs with up to {DEFAULT_LIMITS.maxPdfPages} pages. Password-protected PDFs are not supported.</li>
        <li>Images and rendered pages up to {MP} megapixels each.</li>
        <li>For demonstrations and testing, use synthetic documents rather than real personal records.</li>
      </ul>
      <h3 className="help-h">Limitations</h3>
      <ul className="help-list">
        <li>Detection is pattern-based and can miss information or flag text that is not sensitive.</li>
        <li>Anything you don&rsquo;t redact stays visible in the exported file.</li>
        <li>The exported PDF contains page images only; its text cannot be selected or searched.</li>
        <li>Output checks verify the redacted areas and the file structure. They do not guarantee anonymity.</li>
        <li>
          Comments, form fields and other annotations that are drawn on a PDF page are part of the page image and stay
          visible unless you redact them. Before export you are asked to redact them or keep them.
        </li>
        <li>Rotated or sideways text, and text touching the page edge, may not be detected. Check those areas yourself.</li>
      </ul>
      <h3 className="help-h">Keyboard shortcuts</h3>
      <table className="kbd-table">
        <tbody>
          <tr>
            <td>
              <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Z</kbd>
            </td>
            <td>Undo</td>
          </tr>
          <tr>
            <td>
              <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd>
            </td>
            <td>Redo</td>
          </tr>
          <tr>
            <td>
              <kbd>Delete</kbd> / <kbd>Backspace</kbd>
            </td>
            <td>Remove the selected redaction (suggestions are kept as “visible”)</td>
          </tr>
          <tr>
            <td>
              <kbd>Esc</kbd>
            </td>
            <td>Stop drawing / clear the selection</td>
          </tr>
          <tr>
            <td>
              <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd>
            </td>
            <td>Move the focused redaction (with <kbd>Shift</kbd>: resize)</td>
          </tr>
          <tr>
            <td>
              <kbd>Enter</kbd>
            </td>
            <td>Toggle a focused suggestion between redacted and visible</td>
          </tr>
        </tbody>
      </table>
      <p className="muted small" data-testid="app-version">
        Privacy Document Shield {import.meta.env.VITE_PDS_VERSION ?? 'dev'} · research prototype · use synthetic documents
      </p>
    </Modal>
  );
}
