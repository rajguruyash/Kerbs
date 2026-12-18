import type { DeliveryKind, IssueType, OrderItem, Remedy } from '../types.js';

export interface Issue {
  id: string;
  type: IssueType | 'unclear';
  itemHint?: string; // raw text the customer used for the pair
  itemIndex?: number; // resolved index into order.items
  unworn?: boolean; // customer says the pair is unworn, with tags, box and invoice
  tagAttached?: boolean; // authenticity: the Kerb tag is still attached
  wantedSize?: string; // size exchange: the UK size the customer wants instead
  wanted?: Remedy;
}

export type Stage = 'collecting' | 'recommended' | 'escalated' | 'closed';

export interface CaseState {
  sessionId: string;
  orderId?: string;
  verified: boolean; // the customer proved they own the order (email or last 4 digits of the phone)
  verifyAttempts: number;
  userId?: string; // the signed-in account this conversation belongs to; its orders open without proof
  userName?: string;
  issues: Issue[];
  asked: Record<string, number>; // slot -> times asked
  pending: string[]; // slots asked in the previous bot turn
  decided: Record<string, Decision>; // issueId -> decision
  stage: Stage;
  flow?: 'case' | 'status'; // what the customer was asked to identify themselves for
  ticketId?: string;
  requests: { issueId: string; id: string; kind: Remedy }[];
  turns: number;
  history: { role: 'user' | 'bot'; text: string }[];
  context: { productId?: string; lastProducts?: string[]; lastSize?: string };
  updatedAt: number;
}

export type Slot = { key: string; kind: 'order' | 'proof' | 'reason' | 'item' | 'unworn' | 'tag' | 'size' | 'address'; issueId?: string };

export interface Citation {
  ruleId: string;
  title: string;
  docTitle: string;
  effective: string;
  text: string;
  role: 'applied' | 'superseded' | 'conflict';
  decisive: boolean; // grants or denies a remedy (as opposed to only adding a requirement or a note)
  note?: string;
}

export interface Decision {
  issueId: string;
  type: IssueType;
  item?: OrderItem;
  status: 'recommend' | 'deny' | 'escalate' | 'info';
  allowed: Remedy[];
  denied: Remedy[];
  held?: Remedy[]; // remedies two policies dispute and a person must settle
  facts?: string[]; // plain lines computed in code: fees, refund amounts, when a window closed
  requires: string[];
  notes: string[];
  citations: Citation[];
  escalationReason?: string;
  followUp?: string; // a part of the answer that two policies dispute: a human confirms it, the rest stands
  info?: string; // plain facts for status-style decisions
  wanted?: Remedy;
  fee?: number; // computed in code (exchange fee, cancellation charge)
  deadline?: string; // computed in code (when a window closes)
}

export interface ProductQuery {
  text: string;
  brand?: string;
  category?: string;
  colour?: string;
  maxPrice?: number;
  minPrice?: number;
  size?: string;
  delivery?: DeliveryKind;
  productId?: string;
  compare?: boolean;
}

export interface IssueMention {
  type: IssueType | 'unclear';
  itemHint?: string;
  unworn?: boolean;
  tagAttached?: boolean;
  wantedSize?: string;
  wanted?: Remedy;
}

export type Intent = 'case' | 'status' | 'product' | 'pincode' | 'policy' | 'other';

export interface Extraction {
  /** Angry wording (rules only). */
  frustrated?: boolean;
  intent: Intent;
  orderId?: string;
  proof?: { email?: string; last4?: string };
  issues: IssueMention[];
  unworn?: boolean;
  tagAttached?: boolean;
  answer?: 'yes' | 'no';
  choice?: number; // 1-based answer to a numbered question
  size?: string; // a bare UK size the customer mentioned
  wantsHuman?: boolean;
  accepts?: boolean;
  declines?: boolean;
  greeting?: boolean;
  thanks?: boolean;
  pincode?: string;
  product?: ProductQuery;
  isQuestion: boolean;
  source: 'rules' | 'llm+rules';
}

export interface ProductCard {
  id: string;
  title: string;
  brand: string;
  price: number;
  mrp: number;
  image: string;
  sizesInStock: string[];
  delivery: DeliveryKind;
  note?: string; // e.g. "UK 9: 4 in stock"
}

export interface TraceRetrieved {
  id: string;
  doc: string;
  score: number;
  coverage: number;
  vector: number;
  lexical: number;
  why: string[];
  stale?: boolean;
  conflict?: boolean;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  route: 'case' | 'status' | 'faq' | 'product' | 'smalltalk' | 'escalation' | 'pincode' | 'verify';
  suggestions: string[];
  products?: ProductCard[];
  trace: {
    cache?: 'hit' | 'miss';
    llm: { extract: boolean; answer: boolean; model?: string; fallback?: string };
    extraction?: Extraction;
    missing: string[];
    stage: Stage;
    facts: Record<string, unknown>;
    retrieved: TraceRetrieved[];
    rulesChecked?: { issue: string; fetched: number; applicable: string[]; live: string[]; held: string[] }[];
    decisions: Decision[];
    guards: string[]; // what the output checks did, e.g. "numbers grounded", "rejected: cited unknown policy"
    ticketId?: string;
    ms?: number;
  };
}
