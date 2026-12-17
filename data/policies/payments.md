---
id: payments
title: Payments, EMI & Cash on Delivery
kind: policy
effective: 2026-09-01
---
# Payments, EMI & Cash on Delivery

## B1: Payment methods
<!-- topic: payment_methods -->
You can pay by credit or debit card, UPI, net banking, supported wallets, EMI, or partial cash on delivery. All payment is taken when you place the order. High-value orders may need extra verification before dispatch.

## B2: EMI
<!-- topic: emi -->
EMI is available on orders of ₹3,000 and above on supported credit cards. The monthly figure on each product is an estimate over 9 months. The final amount, interest and fees are set by your bank at checkout.

## B3: Partial cash on delivery
<!-- topic: cod_policy -->
Partial cash on delivery is available on eligible pairs and pin codes. You pay a 15% advance online to reserve the pair, and the balance in cash when it is delivered. The advance is not refunded if you cancel (see X4).

## B4: Duplicate charge
If your payment record shows two successful charges for one order, we reverse the extra charge. After we verify it with the payment gateway, the reversal reaches you within 5 to 7 business days.
<!-- rule: {"issue":["billing"],"when":{"duplicateCharge":true},"allow":["charge_reversal"],"requires":["We verify the duplicate with the payment gateway and reverse it within 5 to 7 business days"]} -->

## B5: Only one charge on record
If our record shows only one successful charge, there is nothing to reverse. A second entry on your statement is often a pending authorisation hold, which your bank releases by itself within 5 to 7 business days.
<!-- rule: {"issue":["billing"],"when":{"duplicateCharge":false},"deny":["charge_reversal"],"notes":["A pending bank authorisation hold usually drops off by itself within 5 to 7 business days"]} -->

## B6: Money debited but no order
<!-- topic: failed_payment -->
If money left your account but no order confirmation arrived, the bank reverses failed debits automatically within 5 to 7 business days. If it does not, contact support with the transaction reference.
