---
id: shipping
title: Shipping & Delivery Policy
kind: policy
effective: 2026-11-01
---
# Shipping & Delivery Policy

How and when orders are verified, dispatched and delivered, and what happens when something goes wrong in transit.

## S1: Verification and dispatch
<!-- topic: dispatch_time -->
After payment every order goes through verification: authentication, stock, payment and anti-fraud checks. Dispatch happens 7 to 12 working days after verification, and up to 14 working days in peak periods such as sale weeks. Working days are Monday to Friday, excluding public holidays. Kerb Now and Kerb Xpress pairs are verified in advance and follow their own timelines.

## S2: Couriers and tracking
<!-- topic: tracking -->
Once an order is dispatched you receive an email and an SMS with the courier name and the tracking number (AWB), and the Track Your Order page shows each scan. Courier transit takes 2 to 6 days after dispatch, depending on the pin code.

## S3: Delivery attempts
<!-- topic: failed_delivery -->
The courier makes 2 delivery attempts. If both fail, the parcel goes back to our warehouse. Redelivery is possible after you pay the redelivery charge shown on the Track Your Order page.

## S4: Dispatch took too long
If we have not dispatched your order within 14 working days of verification, you can cancel it for a full refund to the original payment method.
<!-- rule: {"issue":["late_delivery"],"when":{"dispatched":false,"cancelled":false,"workingDaysSinceVerification":{"gt":14}},"allow":["refund"],"requires":["Ask me to cancel and we refund the full amount to the original payment method"]} -->

## S5: Courier delays after dispatch
Once a parcel has been handed to the courier, Kerb is not liable for delays caused by the courier or by events outside our control, and shipping charges are not refunded for a late delivery. If the parcel has not arrived 10 days after dispatch, we open a courier trace (see S6).
<!-- rule: {"issue":["late_delivery"],"when":{"dispatched":true},"whenAny":[{"delivered":true},{"delivered":false,"daysSinceShipped":{"lt":10}}],"deny":["refund","shipping_fee_refund"]} -->

## S6: Parcel lost or late? Courier trace after 10 days
If your parcel has not arrived 10 days after dispatch, we open a courier trace within 2 business days and update you within 5 business days.
<!-- rule: {"issue":["late_delivery","missing_package"],"when":{"delivered":false,"dispatched":true,"daysSinceShipped":{"gte":10}},"allow":["investigation"],"requires":["We open a courier trace within 2 business days and update you within 5 business days"]} -->

## S7: Parcel lost or still missing after 14 days
If the parcel is still not delivered 14 days after dispatch, you can choose a replacement or a refund.
<!-- rule: {"issue":["missing_package"],"when":{"delivered":false,"dispatched":true,"daysSinceShipped":{"gte":14}},"allow":["replacement","refund"]} -->

## S8: Marked delivered but not received
If the courier shows your parcel as delivered and you did not receive it, we verify proof of delivery with the courier. This can take up to 72 hours, and for OTP deliveries we rely on the courier's OTP confirmation.
<!-- rule: {"issue":["missing_package"],"when":{"delivered":true},"allow":["investigation"],"requires":["We verify proof of delivery with the courier, which can take up to 72 hours, and update you by email"]} -->

## S9: Changing the delivery address
You can change the delivery address or pin code until the order is dispatched.
<!-- rule: {"issue":["address_change"],"when":{"dispatched":false,"cancelled":false},"allow":["address_update"]} -->

## S9b: Address changes after dispatch
After dispatch the address cannot be changed, because the parcel is already with the courier. Ask the courier to redeliver, or reach us as soon as it arrives.
<!-- rule: {"issue":["address_change"],"when":{"dispatched":true},"deny":["address_update"]} -->

## S10: Damage on arrival within 48 hours
Report damage on arrival within 48 hours of delivery, with clear photos of the pair and the box. We offer a replacement, or a refund after validation.
<!-- rule: {"issue":["damaged"],"when":{"delivered":true,"hoursSinceDelivery":{"lte":48}},"allow":["replacement","refund"],"requires":["Send clear photos of the pair and the box within 48 hours of delivery"]} -->

## S10b: Damage reported after 48 hours
Damage reported more than 48 hours after delivery cannot be accepted.
<!-- rule: {"issue":["damaged"],"when":{"hoursSinceDelivery":{"gt":48}},"deny":["replacement","refund"]} -->

## S11: Where cancellation refunds go
<!-- topic: cancel_refund_destination -->
Orders cancelled before dispatch are refunded to the original payment method, after a 3% deduction for banking and transaction fees.
