# TradeFlow Marketplace

first prompt 
Build the UI only for the Vendor side, the real-time request flow, and the Manager's response and selection screens. Use mock data. Do not add backend logic, automation, security rules, database changes, or real-time sync. Do not change the Manager's new request flow, the home page, or login. Keep the existing premium styling.

**1. Vendor onboarding, one time.** After signing up and logging in for the first time, the vendor sees a "Choose your business" screen. They pick the business type they supply, such as Gold Smith, and then the categories they sell. The choice is shown as permanent. On later logins, skip this and open the workspace directly.

**2. Vendor workspace sections.** Overview, Incoming requests, Quotes and invoices, Orders, My catalog, Profile and location, Messages, and Settings. Overview shows cards for new requests, pending quotes, active orders, and earnings. The top bar has a three-dot menu with a Settings icon, and log out is the only way to switch accounts.

**3. Incoming requests.**
- Show only requests that match the vendor's business type, sorted by distance.
- Each card shows items, quantity, distance, required-by date, urgency, and a Accept and Reject button.
- Each requested item has a small stock badge: In stock, Out of stock, or Not in your catalog.
- If every item is in stock, highlight Accept with "In stock now" pre-selected. Otherwise highlight Reject with "Out of stock" pre-selected. The vendor can always override. This is a visual hint only, with no automation.

**4. Accept dialog.** The vendor picks one or more reason tags and adds a short message.
- In stock now.
- Nearby, with the distance auto-shown.
- Multiple brands, with a brand showcase section.
- Fast delivery, with an estimated time.
- Best price or bulk discount.
- Certified or genuine brand dealer.
- Free delivery above a set amount. The vendor enters the amount, and it is optional because delivery is the vendor's responsibility.

**5. Reject dialog.** The vendor picks one reason, with an optional note: Out of stock, Item not in catalog, Too far, Cannot meet the date, Quantity unsuitable, Budget mismatch, Not taking new orders, or Other.

**6. Manager responses view.**
- The manager focuses on accepted vendors. Show an "Accepted" list with a live-looking counter like "10 vendors accepted".
- Each accepted card shows vendor name, distance, rating or a "New" badge, offered brands, price range, delivery time, the reason tags, and the message.
- Rejections sit in a collapsed "Rejected" tab showing only the reason tag and note, with a summary line like "6 rejected: 3 out of stock, 2 too far, 1 date issue".
- The manager can compare accepted vendors side by side, open chat with any of them, and select exactly one vendor per request.

**7. After selection.**
- The request status becomes "Vendor selected".
- The chosen vendor sees a "You've been selected" state and an invoice form pre-filled with the manager's items and quantities.
- The other accepted vendors see "Request closed".

**8. Invoice.**
- The vendor fills unit price per item, delivery charge, GST, an optional note, and a delivery estimate.
- The total calculates live on screen, with Preview and Send invoice buttons.
- The manager sees the invoice and can Approve or Reject.
- After approval, the vendor marks Dispatched, the manager marks Delivered, and then the manager can rate the vendor.

**9. My catalog, the inventory table.**
- Show the same Gold Smith catalog as the manager's request form, one row per item, grouped by category.
- Columns: Category, Item, In stock toggle, Quantity available, Unit price, Brands, and Last updated.
- Add filters for All, In stock, and Out of stock, plus a search box and an Add item button.
- It uses mock data. The stock badges on incoming requests read from this table's mock data.

**10. Out of scope.** No automatic accept or reject logic, no notifications backend, no security or role enforcement, and no Delivery Partner work. I'll handle those separately.

second after :
Upgrade the existing app in this project. This project is FRONTEND ONLY. Do not build or add any backend, database, server functions, authentication service, automation, security enforcement, payment processing, or real-time sync. All data stays in the browser local store. Keep the existing premium styling, components and routes. Keep the Manager, Vendor and Delivery Partner flows working as they are, and apply the changes below.
1. Remove all demo data
• Remove every seeded demo record: requests, vendor responses, invoices, messages, vendors, delivery partners, delivery jobs, earnings, history and ratings.
• Keep only the demo accounts (email and password), one per role: Manager, Vendor and Delivery Partner, so I can sign in and test.
• Keep the catalog, since it is structure and not demo data.
• After signing in, every screen starts empty with a proper empty state and a clear call to action. Data appears only when I create it myself: a request, an acceptance, an invoice, a delivery job.
• I must be able to test it as a real flow across roles, signing in as Manager in one window and Vendor or Delivery Partner in another and seeing what I created.
• Remove hard-coded demo OTPs from the screens. The pickup and delivery codes are generated when a delivery job is assigned. The vendor sees the pickup code, the manager sees the delivery code, and the partner enters them.
• Add a Reset test data button in Settings, with a confirmation dialog, that clears everything I created and keeps only the accounts.
2. Portal behaviour
• The app must behave like a portal. Once a user signs in, they stay signed in across refresh and reopening the browser until they press Log out.
• Each role keeps its own saved role and business type. The next login opens the same workspace directly, never the role chooser again.
• Each role is a separate, self-contained application. A Manager never sees Vendor or Delivery Partner screens and the other way round.
• Switching roles is only possible by logging out and signing in with a different account, from the three-dot or profile menu.
• Replace all browser confirm and alert popups with styled confirmation dialogs.
3. Common features for Manager, Vendor and Delivery Partner
• Top bar profile menu. Avatar with photo, name, role and business, then My profile, Settings, Help and Log out.
• Profile page. Photo upload with a crop preview, name, phone, email, business details, address, and logo or banner for businesses. Role and business type are shown as locked.
• Settings with tabs:
    ◦ Account: edit details, change email or phone, language and timezone.
    ◦ Notifications: toggles for new request, accepted, invoice, delivery update and messages, plus quiet hours.
    ◦ Security, UI only: change password form, active sessions list, and a two-step verification toggle.
    ◦ Appearance: light, dark or system, and text size.
    ◦ Preferences: currency, date format and default views.
    ◦ Danger zone: log out of all devices, deactivate account, and Reset test data.
• Notification center. A bell with an unread count, grouped by type, with mark as read and filters. Items are created by the user's own actions.
• Global search with a keyboard shortcut, and breadcrumbs on inner pages.
• Activity log. A timeline of what the user did.
• Help centre. FAQs, contact support form, and report a problem.
• Polish. Empty states, loading skeletons, toasts, dark mode, and a responsive mobile layout.
4. Manager extras
• Dashboard analytics: requests, accepted quotes, spend, and delivery status.
• Saved addresses, favourite vendors, request templates and reorder.
• Invoice history with download as PDF layout, and spend reports.
• Team members section, UI only.
• Rename the Messages sidebar link so it opens a real messages page for the manager, not the vendor sourcing screen.
• Vendors page: show each vendor's rating, distance, categories and a message button, not only a name card.
5. Vendor extras
• Sales analytics, business hours and holiday mode, price lists, bulk stock updates, low-stock alerts, quote templates and a reviews tab.
• Messages: a real chat list with managers and delivery partners, not a list of names.
• Assign delivery partner. After the manager approves an invoice, the vendor sees a Create delivery job form: pickup address (pre-filled from the saved business location), drop address, item list, package size and weight, required-by time and a fee offer. Show nearby delivery partners on a map and in a list, sorted by distance between the vendor's location and each partner's live location, each with a Live badge. The vendor can send the job to the nearest partners, see Pending, Accepted, Declined with reason or Counter-offer, and select one partner. The others show Job closed. This replaces the current single Mark dispatched shortcut.
6. Delivery Partner extras
• Earnings charts and payout history, shift scheduler, trip history with proof photos, document expiry reminders, a safety centre with an SOS button, ratings and feedback, and a vehicle log.
• Job requests must come from delivery jobs that vendors create, not from fixed mock data.
• Distances are computed from the partner's live position and the vendor's pickup location. Remove all hard-coded km values.
• Onboarding: later steps must be validated. Do not allow Next until required fields, uploads and payout details are filled in.
• No radius selector, distance choice, or area picker anywhere. Live location turns on when the partner allows it.
7. Map
• Replace the placeholder map with a real map component showing vendor pins, delivery partner pins with Live badges, and the route from pickup to drop.
• Use the browser location for the partner's position. If no map key is configured, show a clean fallback with coordinates and a note, without breaking the screen.
8. Fix list
• Replace the stale roadmap with an accurate one.
• Keep User role references out of login, signup and role labels.
• Fix any screen that still reads fixed demo values.
9. Out of scope
No backend, no database, no automation, no security enforcement, no payments, no real-time sync. I will wire those myself later. Keep function names and return shapes in the local action files so a backend can replace them without changing the screens.

third prompt :
**Role colour theme prompt:**

Add a role-based colour theme to the whole app. Frontend only, no backend. Keep the existing layout and components.

**1. Home page hover.** On the home page role chooser, when the cursor moves over a role card (Manager, Vendor, Delivery Partner), the page accent colour changes smoothly to that role's colour. Animate the card, its glow and the page background tint with a soft transition. When the cursor leaves, return to the neutral brand colour.

**2. Click locks the theme.** Clicking a card makes the theme static for that role. No more hover animation. The login page opens already themed in that colour, including the buttons, links, input focus rings, illustrations and the role badge.

**3. Whole app themed.** After login, the entire workspace uses that role's colour: sidebar highlights, buttons, badges, charts, progress bars, links and focus rings. Use CSS variables, so one role class sets every accent token. The theme persists until logout and is remembered with the saved role.

**4. Premium palette, my suggestion.**

- **Manager:** deep indigo and sapphire, calm and authoritative.

- **Vendor:** rich emerald and deep teal, suggesting trade and growth.

- **Delivery Partner:** warm amber and burnt orange, energetic and visible.

Keep a neutral off-white or dark base, and make sure text contrast stays accessible in light and dark mode. Do not use harsh neon.

**5. Polish.** Respect reduced-motion settings by switching colours without animation. Do not change any logic or data.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/62c8640b-5b7a-43e3-a179-5061c01393af).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
