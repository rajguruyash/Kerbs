---
id: year-end-sale
title: Year-End Sale 2026 Terms
kind: policy
effective: 2026-12-01
---
# Year-End Sale 2026 Terms

The Year-End Sale runs for orders placed from 1 December to 31 December 2026, with up to 40% off selected pairs. Orders placed in the sale carry a "Year-End Sale" tag on the order page, which is what unlocks the terms below.

## H1: Store credit for a change of mind
Orders placed during the Year-End Sale can be returned unworn within 15 days of delivery for a Refund Gift Card, even if you changed your mind. Refunds to the original payment method are still not available for a change of mind (see R3). The pair must come back with its tags, box and invoice. Reverse pickup is arranged within 3 calendar days of approval, and the Refund Gift Card is issued after the pair passes inspection.
<!-- rule: {"issue":["change_of_mind"],"when":{"saleOrder":true,"unworn":true,"daysSinceDelivery":{"lte":15}},"allow":["gift_card"],"requires":["Pack the pair unworn with tags, box and invoice; reverse pickup is arranged within 3 calendar days of approval","Your Refund Gift Card is issued after the pair passes inspection"]} -->

## H2: Longer size exchange
Sale orders get a longer size-exchange window of 45 days instead of 30. The exchange fee (the higher of ₹500 or 10% of the pair's price) and the unworn conditions still apply (see R5). Reverse pickup is arranged within 3 calendar days of approval.
<!-- rule: {"issue":["size_exchange"],"when":{"saleOrder":true,"sizeExchangeEligible":true,"hasOtherSize":true,"unworn":true,"daysSinceDelivery":{"lte":45}},"allow":["exchange"],"requires":["Pay the exchange fee (the higher of ₹500 or 10% of the pair's price) before we process the swap","Pack the pair unworn with tags, box and invoice; reverse pickup is arranged within 3 calendar days of approval"],"notes":["The exchange fee is non-refundable and any price difference is payable"]} -->
