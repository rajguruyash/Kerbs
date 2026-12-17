---
id: custom
title: Kerb Custom (Personalised Pairs) Policy
kind: policy
effective: 2026-10-10
---
# Kerb Custom (Personalised Pairs) Policy

Kerb Custom pairs carry your initials on the heel tab or a custom colourway. Each pair is made for you after you order.

## P1: Custom pairs are final
Because each custom pair is made for you, we cannot accept returns, refunds or size exchanges for change of mind, colour preference or a size ordered in error.
<!-- rule: {"issue":["change_of_mind","size_exchange"],"when":{"personalized":true},"deny":["refund","exchange"]} -->

## P1b: Damaged custom pairs (original policy)
If a custom pair arrives damaged, report it within 72 hours of delivery and we will offer a replacement or a refund.
<!-- rule: {"issue":["damaged"],"when":{"personalized":true,"hoursSinceDelivery":{"lte":72}},"allow":["replacement","refund"]} -->

## P3: Lead time
<!-- topic: custom_lead_time -->
Custom pairs are made to order and ship 15 to 20 working days after you place the order.
