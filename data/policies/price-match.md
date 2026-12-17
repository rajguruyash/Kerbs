---
id: price-match
title: Money Back Guarantee (Price Match)
kind: policy
effective: 2026-10-01
---
# Money Back Guarantee (Price Match)

## M1: Claiming a price match within 6 hours
If you find an identical new pair cheaper on another reputable Indian website, claim within 6 hours of placing your order. Send the product link and a timestamped screenshot of the lower price. A reputable site has at least 50,000 monthly visits and ranks in the top 10 Indian sneaker retail or resale sites, so send evidence of that too. If the claim is approved we refund the full amount to the original payment method, and an order that has not been dispatched is cancelled.
<!-- rule: {"issue":["price_match"],"when":{"hoursSincePlaced":{"lte":6}},"allow":["price_match"],"requires":["Send the product link and a timestamped screenshot of the lower price within 6 hours of placing the order","Send evidence that the other site is reputable: at least 50,000 monthly visits and a top 10 rank among Indian sneaker sites"]} -->

## M2: Claims after 6 hours
Price match claims made more than 6 hours after the order was placed are not accepted.
<!-- rule: {"issue":["price_match"],"when":{"hoursSincePlaced":{"gt":6}},"deny":["price_match"]} -->

## M3: What does not count
<!-- topic: price_match_limits -->
Auction sites, unauthorised dealers, private sellers, clearance or liquidation prices and pricing typos do not count. Each customer can make 1 claim per day. Kerb may change or end this offer at any time.
