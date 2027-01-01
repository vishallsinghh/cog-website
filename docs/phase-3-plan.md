# Phase 3 plan

Read `CLAUDE.md` before starting. One branch and one PR per task.

## 1. Remove the Reports section

Reports are no longer part of the product. Remove the Reports page, its sidebar link, its permission and its text, so nothing in the app refers to it.

## 2. Member ID

Every member gets a unique COG Member ID when an admin approves their account.

- The ID is issued automatically on approval, in the format `COG-000001`.
- A member's ID never changes and is never given to anyone else, even if their status changes later.
- Members who are already approved get an ID too.
- The member sees their ID on their dashboard and profile; staff see it in the members sheet and can search by it.
- The member is told by SMS that they are approved, with their Member ID. Until MSG91 is connected, this message, like every OTP, is printed in the console.

## 3. Donations (Razorpay)

Connect the existing donate page to Razorpay so people can donate online. Use Razorpay test keys.

- A donor fills in the donate form, pays through Razorpay, and gets a receipt number once the payment is confirmed.
- A donation is only marked paid when Razorpay confirms it, including when the donor closes the page before returning to the site.
- Failed or cancelled payments show a clear message and let the donor try again.
- One-time donations only for now; hide the monthly option.
- Signed-in members see a list of their own donations with receipts.
- Staff get the Donations page in the dashboard: a list of all donations with search, filters, totals and an Excel export, following the same permissions as the rest of the dashboard.

## 4. Blog (Sanity)

Add a blog managed through Sanity Studio.

- COG's team writes and publishes posts in Sanity Studio, available at `/studio`.
- Each post has a title, cover image, short summary, body text and publish date, in English and Gujarati. If the Gujarati text is missing, the English is shown.
- The public Updates page lists published posts, newest first, and each post has its own page.
- A newly published or edited post appears on the site without a redeploy.
- The dashboard Content page links to the Studio and shows the latest posts.

## Order

1. Remove Reports
2. Member ID
3. Donations
4. Blog

Donations and Blog can be worked on at the same time.
