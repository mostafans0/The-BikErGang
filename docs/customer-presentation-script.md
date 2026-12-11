# Customer presentation walkthrough

## Before the meeting

1. Set private `PRESENTATION_CUSTOMER_EMAIL` and `PRESENTATION_CUSTOMER_PASSWORD` environment values and run `npm run presentation:seed` once to create a new prepared customer and cart. The command refuses to overwrite an existing account.
2. Run `npm run presentation:reset` before a repeated walkthrough.
3. Start the site with `npm run dev`.
4. Sign in as `presentation.rider@bikergang.local` and keep an administrator session available in a separate window.

## Customer journey

1. Open the homepage and introduce the premium motorcycle catalog.
2. Open Shop and search for a jacket.
3. Open a product and show its specifications, inventory, reviews, Rider Match, compatibility and size guidance.
4. Save the product, add it to compare, and add an available variant to the cart.
5. Open Cart, change quantity, and continue to Checkout.
6. Show Standard and Express delivery estimates and fees.
7. Select Card — Paymob and place the order. The button shows Processing payment before the persisted confirmation appears.
8. Open the order and show Payment Confirmed, payment history and the delivery timeline.
9. For the Fawry path, place or retry an order with Fawry and show the stable Payment Reference and Awaiting Payment state.
10. Open Admin → Orders, confirm that payment, then return to the customer order and refresh to show Payment Confirmed.
11. Change fulfilment to Preparing, Ready for Dispatch, and Dispatched one step at a time. Refresh the customer order between changes to show the timeline and internal shipment reference.
12. Open Notifications to show the current account update feed.
13. Finish with Recommendations and Moto AI. If the live AI service is unavailable, show its graceful unavailable state without interrupting the rest of the journey.

## Failure and retry branch

Set `PRESENTATION_PAYMOB_SCENARIO=failure`, restart, and place an order. Show the saved order, clear failure message, Try Payment Again, and the preserved attempt history. Restore `success` before the main walkthrough.
