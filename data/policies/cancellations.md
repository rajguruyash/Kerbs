---
id: cancellations
title: Order Cancellation Policy
kind: policy
effective: 2026-11-01
---
# Order Cancellation Policy

When an order can be cancelled, and what happens to the money.

## X1: Cancel within 3 hours
You can cancel an order within 3 hours of placing it, as long as the seller has not yet confirmed it. Cancel from the Track Your Order page, by email, or on WhatsApp with your order ID. Kerb Now and Kerb Xpress orders cannot be cancelled (see X2).
<!-- rule: {"issue":["cancel_order"],"when":{"cancelled":false,"nowOrXpress":false,"sellerConfirmed":false,"hoursSincePlaced":{"lte":3}},"allow":["cancel"]} -->

## X2: Kerb Now and Kerb Xpress orders
These pairs are picked and packed the moment you order, so orders placed with Kerb Now or Kerb Xpress cannot be cancelled. You can still use the return, exchange and replacement policies after delivery.
<!-- rule: {"issue":["cancel_order"],"when":{"nowOrXpress":true},"deny":["cancel"]} -->

## X3: Cancellation window closed
After 3 hours, or once the seller has confirmed the order (whichever comes first), the order cannot be cancelled, because the seller has already started preparing the pair.
<!-- rule: {"issue":["cancel_order"],"whenAny":[{"hoursSincePlaced":{"gt":3}},{"sellerConfirmed":true}],"deny":["cancel"]} -->

## X4: Cash on delivery orders
If you cancel a partial cash-on-delivery order, the 15% online advance is not refunded.
<!-- rule: {"issue":["cancel_order"],"when":{"cod":true},"notes":["On a cash-on-delivery order the 15% online advance is not refunded if you cancel"]} -->

## X5: Where cancellation refunds go
<!-- topic: cancel_refund_destination -->
When you cancel an eligible order, the refund is issued as a Kerb Gift Card, after the 3% deduction described in the Refund Policy (F3).
