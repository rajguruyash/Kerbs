---
id: damage
title: Damage & Defects Policy
kind: policy
effective: 2026-12-01
---
# Damage & Defects Policy

This policy replaces the 48-hour damage rules in the Shipping & Delivery Policy (S10 and S10b) from 1 December 2026.

## D1: Damaged or defective on arrival, 72 hours
Report damage or a manufacturing defect within 72 hours of delivery. This replaces the 48-hour window in the Shipping Policy. Send a continuous, uncut unboxing video that starts with the parcel sealed, plus photos of the damage, the pair, the tags and the invoice. We offer a free replacement, or a refund once the claim is validated.
<!-- rule: {"issue":["damaged"],"when":{"delivered":true,"hoursSinceDelivery":{"lte":72}},"allow":["replacement","refund"],"supersedes":["S10","S10b"],"requires":["Send a continuous, uncut unboxing video that starts with the parcel sealed, plus photos of the damage, the pair, tags and invoice, within 72 hours of delivery"]} -->

## D2: Damage reported after 72 hours
Damage or defects reported more than 72 hours after delivery cannot be accepted, because we can no longer tell transit damage from damage after delivery.
<!-- rule: {"issue":["damaged"],"when":{"hoursSinceDelivery":{"gt":72}},"deny":["replacement","refund"]} -->

## D3: What counts as damage
<!-- topic: damage_definition -->
Damage includes a crushed or torn box with marks on the pair, scuffs or stains that were there on arrival, sole separation, loose stitching, missing parts and manufacturing defects. Normal creasing, wear from use, and fit or comfort concerns are not damage.

## D4: The unboxing video
<!-- topic: unboxing_video -->
We need one continuous, uncut video: the parcel sealed, opened on camera, the pair and tags shown, and the damage shown. Edited or cut videos cannot be accepted. Keep the box, tags and invoice until the claim is closed.
