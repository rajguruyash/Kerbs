---
id: authenticity
title: Authenticity & Kerb Verify
kind: policy
effective: 2026-11-23
---
# Authenticity & Kerb Verify

How Kerb checks every pair, and what you can do if you doubt one.

## A1: The five Kerb Verify checks
<!-- topic: authenticity_process -->
Every pair is checked 5 ways before it ships: (1) hand inspection of materials, build, weight and finishing against reference pairs; (2) brand-specific checklists; (3) box, labels, tags, seals and accessories; (4) an expert review, or the brand's own authenticity certificate for selected brands; (5) tagging and sealing with the Kerb tag and a Certificate of Authenticity in the box. A pair that fails any check is rejected, not discounted.

## A2: The Buyer Promise (what it covers)
If you doubt a pair, raise an authenticity request within 10 days of delivery. The pair must be unworn and the Kerb tag must still be attached. Send clear photos of the pair, the Kerb tag, the box label and the stitching. We review it and, if the pair is not authentic, we refund you in full.
<!-- rule: {"issue":["authenticity"],"when":{"delivered":true,"daysSinceDelivery":{"lte":10},"unworn":true,"tagAttached":true},"allow":["authenticity_review"],"requires":["Send your order ID and clear photos of the pair, the Kerb tag, the box label and the stitching","Keep the pair unworn with the Kerb tag attached until the review ends"],"notes":["If the review finds the pair is not authentic, you are refunded in full"]} -->

## A3: Requests after 10 days
Authenticity requests made more than 10 days after delivery are outside the Buyer Promise.
<!-- rule: {"issue":["authenticity"],"when":{"daysSinceDelivery":{"gt":10}},"deny":["authenticity_review"]} -->

## A4: Worn pairs and removed tags
Worn pairs, and pairs whose Kerb tag has been removed, are outside the Buyer Promise, because the tag is how we match a pair to its verification record.
<!-- rule: {"issue":["authenticity"],"whenAny":[{"unworn":false},{"tagAttached":false}],"deny":["authenticity_review"]} -->

## A5: Checking a certificate
<!-- topic: certificate_check -->
There is no public online checker. To confirm a Certificate of Authenticity, contact support with your order ID and the certificate number.

## A6: Who is responsible if a pair is fake
<!-- topic: authenticity_liability -->
Kerb is responsible for every pair that carries a Kerb tag, so Kerb stands behind it. If our review finds a pair is fake or not authentic, Kerb refunds you in full, whoever sold it.
