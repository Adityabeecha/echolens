import { useState } from "react";
import { DeletionPreview, ProductRow, api } from "../api";
import { useAsync, useDialog } from "../hooks";
import { Button } from "../ui";

interface Props {
  product: ProductRow;
  onClose: () => void;
  onDeleted: (id: number) => void;
}

/**
 * Deleting a product destroys its whole history (reference 68-delete).
 * Fetches real record counts from the server and requires exact name confirmation.
 */
export function DeleteProductModal({ product, onClose, onDeleted }: Props) {
  const { data: preview, loading } = useAsync<DeletionPreview>(
    () => api.deletionPreview(product.id), [product.id]);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDialog(onClose, true, !busy);
  const matches = typed.trim() === product.name;

  const remove = async () => {
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteProduct(product.id, product.name);
      onDeleted(product.id);
    } catch (e) {
      setError(String(e).replace("Error: ", ""));
      setBusy(false);
    }
  };

  const rows: [string, number][] = preview
    ? [
        ["Reviews & feedback", preview.reviews],
        ["Problems", preview.cases],
        ["Findings", preview.findings],
        ["Signals", preview.anomalies],
        ["Connected sources", preview.sources],
      ].filter(([, n]) => (n as number) > 0) as [string, number][]
    : [];

  return (
    <div className="inst-scrim" onClick={() => !busy && onClose()}>
      <div
        className="el-overlay-panel el-delete-product-modal inst-modal is-danger"
        onClick={(e) => e.stopPropagation()}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={`Delete ${product.name}`}
      >
        <div className="inst-modal__hazard">
          <span>[ DANGER ZONE // PERMANENT DELETION ]</span>
        </div>

        <div className="inst-modal__body">
          <h2 className="inst-modal__danger-title">Delete {product.name}?</h2>
          {loading ? (
            <p className="inst-modal__copy">Checking what this would remove…</p>
          ) : (
            <>
              <p className="inst-modal__copy">
                This permanently removes the product and everything EchoLens learned about it. This action cannot be undone.
              </p>
              {rows.length > 0 ? (
                <div className="inst-ledger">
                  {rows.map(([label, n]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <b>{n.toLocaleString()}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="inst-modal__copy">Nothing has been collected for this product yet.</p>
              )}
            </>
          )}

          <label className="inst-field">
            <span>Type <code>{product.name}</code> to confirm</span>
            <input
              aria-label="Type the product name to confirm deletion"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && remove()}
              placeholder={product.name}
              className={matches ? "is-matched" : ""}
            />
          </label>

          {error && <div className="inst-modal__error" role="alert">{error}</div>}
        </div>

        <footer className="inst-modal__foot">
          <span className="inst-modal__hint">Irreversible operation</span>
          <div className="inst-modal__actions">
            <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Keep it</Button>
            <Button variant="danger" size="sm" disabled={!matches || busy} loading={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
