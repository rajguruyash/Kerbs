// Domain types shared by the data layer, the retriever, the policy engine and the agent.
// Nothing in here imports a runtime API, so the same code runs on Cloudflare Workers and Node.

export type Remedy =
  | 'refund' | 'replacement' | 'exchange' | 'gift_card'
  | 'cancel' | 'cancel_with_fee'
  | 'shipping_fee_refund' | 'charge_reversal' | 'investigation'
  | 'authenticity_review' | 'price_match' | 'address_update';

export const REMEDIES: Remedy[] = [
  'refund', 'replacement', 'exchange', 'gift_card', 'cancel', 'cancel_with_fee', 'shipping_fee_refund',
  'charge_reversal', 'investigation', 'authenticity_review', 'price_match', 'address_update',
];

export type IssueType =
  | 'damaged' | 'wrong_item' | 'size_exchange' | 'change_of_mind' | 'late_delivery' | 'missing_package'
  | 'billing' | 'refund_status' | 'cancel_order' | 'authenticity' | 'price_match' | 'address_change' | 'missing_accessory';

export const ISSUE_TYPES: IssueType[] = [
  'damaged', 'wrong_item', 'size_exchange', 'change_of_mind', 'late_delivery', 'missing_package',
  'billing', 'refund_status', 'cancel_order', 'authenticity', 'price_match', 'address_change', 'missing_accessory',
];

export type Cond = boolean | number | string | { lt?: number; lte?: number; gt?: number; gte?: number };

/** A machine-readable rule that lives next to the prose it was written from. */
export interface PolicyRule {
  id: string;
  docId: string;
  docTitle: string;
  issue: string[]; // issue types, or ['*']
  when: Record<string, Cond>;
  whenAny: Record<string, Cond>[];
  allow: Remedy[];
  deny: Remedy[];
  supersedes: string[]; // rule ids this rule explicitly replaces
  requires: string[]; // next steps the customer must take
  notes: string[]; // good-to-know lines shown with the decision
  effective: string; // ISO date
}

export type ChunkKind = 'policy' | 'kb' | 'product';

export interface Chunk {
  id: string; // rule id (R3) or doc#n
  docId: string;
  docTitle: string;
  kind: ChunkKind;
  topic?: string; // chunks on the same topic in different documents are compared for freshness and conflicts
  title: string;
  text: string; // what is embedded and shown as the excerpt
  effective: string;
  rule?: PolicyRule;
  supersededBy?: string; // replaced by a newer rule or document on the same topic
  replacedByDoc?: string; // set while chunking when the whole document is replaced; resolved into supersededBy by markSuperseded
  conflictsWith?: string[]; // same topic, different document, same effective date, different text
  productId?: string;
  price?: number; // products only
}

export interface RetrievedChunk {
  chunk: Chunk;
  vectorScore: number;
  lexScore: number;
  fused: number;
  coverage: number; // IDF-weighted share of query terms found in the chunk
  rerank: number;
  why: string[];
}

// ---- catalogue ------------------------------------------------------------
export type Archetype = 'lowtop' | 'runner' | 'hightop' | 'skate' | 'chunky' | 'box' | 'kit';
export type DeliveryKind = 'standard' | 'now' | 'xpress';

export interface ArtSpec {
  archetype: Archetype;
  upper: string; overlay: string; accent: string; midsole: string; outsole: string; lace: string;
  texture?: 'leather' | 'suede' | 'mesh' | 'knit' | 'canvas';
  backdrop?: string;
  mark?: string; // the little text mark on the heel/tongue (a made-up logo, never a real brand)
}

export interface Product {
  id: string;
  brand: string;
  model: string;
  colorway: string;
  title: string;
  category: 'lifestyle' | 'running' | 'basketball' | 'skate' | 'trail' | 'care' | 'box';
  price: number; // INR, inclusive of GST
  mrp: number;
  material: string;
  fit: string;
  tags: string[];
  description: string;
  sizes: Record<string, number>; // UK size -> units in stock (0 = sold out)
  sizeExchange: boolean;
  delivery: DeliveryKind;
  personalized?: boolean;
  finalSale?: boolean;
  surpriseBox?: boolean;
  release: string;
  art: ArtSpec;
  /** Real photographs, if you have the rights to them. When present they replace the generated drawings. */
  images?: { angle: string; src: string }[];
}

// ---- orders ---------------------------------------------------------------
export type OrderStatus = 'placed' | 'verifying' | 'dispatched' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'cancelled';

export interface OrderItem {
  productId: string;
  title: string;
  size?: string;
  price: number;
  personalized: boolean;
  finalSale: boolean;
  surpriseBox: boolean;
  delivery: DeliveryKind;
  sizeExchange: boolean;
}

export interface OrderEvent { at: string; label: string }

export interface RefundRecord {
  status: 'requested' | 'inspection_pending' | 'inspection_passed' | 'processed';
  amount: number;
  method: 'original' | 'neft' | 'gift_card' | 'undecided'; // undecided: two policies disagree and a person confirms
  requestedAt: string;
  inspectedAt?: string;
  processedAt?: string;
}

export interface Order {
  id: string;
  userId?: string; // the account that placed it; orders without one (the demo orders) are opened with email or phone proof
  customer: { name: string; email: string; phone: string };
  items: OrderItem[];
  total: number;
  paymentMethod: 'upi' | 'card' | 'netbanking' | 'emi' | 'cod';
  codAdvance?: number; // online advance on a partial-COD order
  charges: number; // number of successful charges on the payment record
  status: OrderStatus;
  pincode: string;
  placedAt: string;
  verifiedAt?: string;
  sellerConfirmedAt?: string;
  revealedAt?: string; // surprise boxes: when the contents were shown
  shippedAt?: string;
  deliveredAt?: string;
  courier?: string;
  awb?: string;
  campaign?: string; // e.g. year-end-2026
  coupon?: { code: string; discount: number }; // item prices below are already net of each item's share of the discount
  cancelledAt?: string;
  refund?: RefundRecord;
  events: OrderEvent[];
}

// ---- records the agent creates -------------------------------------------
export interface SupportRequest {
  id: string; // RPL-0007
  kind: Remedy;
  orderId?: string;
  itemTitle?: string;
  createdAt: string;
  sessionId: string;
  summary: string;
  next: string[];
  fee?: number;
}

/** open = waiting for our team, answered = our team replied and the customer is next, resolved = closed (a new customer reply reopens it). */
export type TicketStatus = 'open' | 'answered' | 'resolved';

export interface TicketMessage {
  id: string;
  from: 'customer' | 'staff' | 'assistant';
  name?: string;
  text: string;
  at: string;
}

export interface Ticket {
  id: string; // ESC-0001
  sessionId: string;
  orderId?: string;
  customer?: string;
  reason: string;
  summary: string[];
  createdAt: string;
  // Everything below is optional, so tickets written before the support desk existed still read.
  userId?: string; // the signed-in account that owns it; only that account can open it
  email?: string;
  source?: 'assistant' | 'form'; // handed over by the assistant, or raised by the customer on the Tickets page
  subject?: string;
  status?: TicketStatus;
  messages?: TicketMessage[];
  updatedAt?: string;
  lastStaff?: string; // first name of the person who replied last
}

// ---- accounts ----------------------------------------------------------------
export interface User {
  id: string;
  email: string; // stored lower-case
  name: string;
  phone: string;
  createdAt: string;
  pw: { hash: string; salt: string; iter: number };
  /** 'agent' opens the support desk. Self-signup never makes one: only `npm run add-agent` does. */
  role?: 'customer' | 'agent';
}
