---
id: returns
title: Return, Exchange & Replacement Policy
kind: policy
effective: 2026-09-01
---
# Return, Exchange & Replacement Policy

This policy covers wrong items, size exchanges and returns for pairs bought on Kerb. Damage and defects are covered by the Damage & Defects Policy. Every time limit is counted from the delivery time on the courier record.

## R1: Wrong item received
If the pair you receive is not the one you ordered (wrong model, colourway or size), raise a claim within 72 hours of delivery. We arrange a free replacement, or a refund once our team has validated the claim. Every claim needs a continuous, uncut unboxing video that starts with the parcel sealed, plus photos of the pair, the tags, the box label and the invoice.
<!-- rule: {"issue":["wrong_item"],"when":{"delivered":true,"hoursSinceDelivery":{"lte":72}},"allow":["replacement","refund"],"requires":["Send a continuous, uncut unboxing video that starts with the parcel sealed, plus photos of the pair, tags, box label and invoice, within 72 hours of delivery"]} -->

## R2: Wrong item claims after 72 hours
Wrong-item claims raised more than 72 hours after delivery cannot be accepted, because we can no longer check the parcel against our packing record.
<!-- rule: {"issue":["wrong_item"],"when":{"hoursSinceDelivery":{"gt":72}},"deny":["replacement","refund"]} -->

## R3: Change of mind
Kerb does not accept returns for change of mind, colour or style preference, or a size ordered in error. If the size is wrong, a size exchange may be possible on eligible pairs (see R5).
<!-- rule: {"issue":["change_of_mind"],"deny":["refund","replacement","exchange"]} -->

## R4: Worn or incomplete pairs
Pairs that show any sign of wear (creasing, sole dirt or scuffs, marks, odour), or that come back without the original tags, box and invoice, are not eligible for an exchange or a refund. Trying a pair on indoors on a clean surface is fine as long as it shows no wear.
<!-- rule: {"issue":["change_of_mind","size_exchange"],"when":{"unworn":false},"deny":["refund","exchange"]} -->

## R5: Size exchange within 30 days
Pairs marked "Size exchange available" can be swapped for another size of the same product within 30 days of delivery. The pair must be unworn with tags, box and invoice, and the size you need must be live. An exchange fee applies: the higher of ₹500 or 10% of the pair's price, payable before we process the swap. The fee is non-refundable, and any price difference is payable. Once the exchange is approved, reverse pickup is arranged within 3 calendar days.
<!-- rule: {"issue":["size_exchange"],"when":{"sizeExchangeEligible":true,"hasOtherSize":true,"unworn":true,"daysSinceDelivery":{"lte":30}},"allow":["exchange"],"requires":["Pay the exchange fee (the higher of ₹500 or 10% of the pair's price) before we process the swap","Pack the pair unworn with tags, box and invoice; reverse pickup is arranged within 3 calendar days of approval"],"notes":["The exchange fee is non-refundable and any price difference is payable"]} -->

## R6: Pairs without size exchange
Some pairs are marked "No size exchange": limited drops, final-sale pairs, custom pairs, Surprise Boxes and anything sold without sizes. These cannot be swapped for another size.
<!-- rule: {"issue":["size_exchange"],"when":{"sizeExchangeEligible":false},"deny":["exchange"]} -->

## R7: Needed size is not live
A size exchange needs another live size of the same product. If no other size is live, we cannot offer the exchange. If an exchange cannot go ahead after you have paid the fee, the fee is returned to you.
<!-- rule: {"issue":["size_exchange"],"when":{"sizeExchangeEligible":true,"hasOtherSize":false},"deny":["exchange"],"notes":["If an exchange cannot go ahead after you have paid the fee, the fee is returned"]} -->

## R8: Size exchange window
Size exchange requests made more than 30 days after delivery cannot be accepted.
<!-- rule: {"issue":["size_exchange"],"when":{"daysSinceDelivery":{"gt":30}},"deny":["exchange"]} -->
