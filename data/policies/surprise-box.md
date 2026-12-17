---
id: surprise-box
title: Surprise Box Terms
kind: policy
effective: 2026-11-15
---
# Surprise Box Terms

Surprise Boxes are sealed, numbered boxes. A box is assigned to you after payment, and its contents appear in Your Orders or in an optional animated reveal.

## Z1: Cancelling within 5 minutes of the reveal
You can cancel a Surprise Box only before it is dispatched and within 5 minutes of first seeing its contents. The deadline is shown in IST. If you keep the box or do nothing by the deadline, it ships. A cancellation charge of 15% of the amount paid applies, and the rest is issued as a Refund Gift Card (see G1).
<!-- rule: {"issue":["cancel_order"],"when":{"surpriseBox":true,"dispatched":false,"minutesSinceReveal":{"lte":5}},"allow":["cancel_with_fee"],"deny":["cancel"],"notes":["The cancellation charge is 15% of the amount paid for the box, and the rest comes back as a Refund Gift Card"]} -->

## Z2: After the window
Once the 5-minute window has passed, or once the box has been dispatched, a Surprise Box cannot be cancelled.
<!-- rule: {"issue":["cancel_order"],"whenAny":[{"surpriseBox":true,"minutesSinceReveal":{"gt":5}},{"surpriseBox":true,"dispatched":true}],"deny":["cancel","cancel_with_fee"]} -->

## Z3: No returns for change of mind
Surprise Box contents cannot be returned or exchanged for change of mind, style or size. Damaged, defective or wrong-item claims follow the Damage & Defects Policy.
<!-- rule: {"issue":["change_of_mind","size_exchange"],"when":{"surpriseBox":true},"deny":["refund","exchange","gift_card"]} -->

## Z4: If Kerb cancels a box
If Kerb or the seller cancels a box, you get the full amount back to the original payment method, plus compensation equal to the 15% charge. Your rights for defective, counterfeit or undelivered goods are not affected.
