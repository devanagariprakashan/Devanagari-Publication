// Pre-order rules shared by the checkout page and the order APIs.
// A pre-order book carries its own release date. An order is a pre-order when EVERY book in it is a
// pre-order; mixing pre-order and normal books is refused (the normal books would be stuck waiting).

export type PreorderBook = { is_preorder?: boolean | null; release_date?: string | null };

export type PreorderSummary = {
  /** Every book in the order is a pre-order (and there is at least one). */
  preorder: boolean;
  /** Pre-order and normal books are mixed. */
  mixed: boolean;
  /** The latest release date among the pre-order books (YYYY-MM-DD), or null. */
  shipDate: string | null;
};

export const PREORDER_MIX_MESSAGE =
  "Pre-order books can only be ordered together with other pre-order books. Please order the pre-order books separately.";

export const PREORDER_NO_COD_MESSAGE = "Cash on Delivery is not available for pre-orders. Please pay online.";
export const PREORDER_NO_ONLINE_MESSAGE = "Online payment is not available for pre-orders. Please choose Cash on Delivery.";

export function summarizePreorder(books: PreorderBook[]): PreorderSummary {
  const pre = books.filter((book) => book.is_preorder);
  const mixed = pre.length > 0 && pre.length < books.length;
  const dates = pre.map((book) => book.release_date ?? "").filter((date) => /^\d{4}-\d{2}-\d{2}/.test(date)).map((date) => date.slice(0, 10));
  // ISO dates sort correctly as strings; the latest date is the one we can promise for the whole order.
  const shipDate = dates.length ? dates.sort()[dates.length - 1] : null;
  return { preorder: pre.length > 0 && !mixed, mixed, shipDate };
}
