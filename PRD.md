# Auctionly Product Requirements Document

**Version** V1 · **Status** Draft for review

## 1. Product objective

Auctionly is a web app for running live player auctions. An organizer creates a room, sets up teams and virtual budgets, imports player names, and runs the auction. Teams can bid in person, online, or both in the same room. Everyone with access sees the same auction state, and the organizer confirms each sale and publishes the final results.

V1 succeeds when an organizer can run an auction from setup to published rosters, repeating unsold players until they sell, without keeping a separate record of bids or team budgets.

## 2. Users and permissions

| Role | What they can do |
| --- | --- |
| Admin | Create and configure the room, share access, approve or revoke captain access, record bids on behalf of teams, start or pause bidding, confirm player outcomes, advance the auction, and publish results. |
| Approved captain | Bid for their assigned team from their device and view the shared auction state. |
| Spectator | View the lobby, live auction, and published results after joining. |

The room creator is the admin. The admin enters each captain's name during setup. A remote captain joins as a viewer and enters the private code for the selected team to submit a team request. The admin then approves the request to grant bidding access. Every team must have an approved captain before bidding starts; team requests close after the start. Approved captains use a separate waiting page before the auction starts, without a player-name preview. A viewer with a pending or declined request can still watch. Captain access requires no account and survives refresh or reconnection in the same browser. Captain session recovery is scoped to that browser in V1.

## 3. Rooms and setup

### 3.1 Room access and lobby

- The admin chooses a public or private room and receives a shareable room link.
- A public room is accessible to anyone with its link. V1 assumes link-based access without a public directory.
- A private room requires the link and a room code. Validate the code before granting access to the lobby, live updates, or results. Room entry and team approval are separate permissions.
- The lobby shows the auction status, the scheduled start time and time zone where applicable, and the team request flow. The admin can share the lobby link before starting bidding.
- A participant opening a room link during or after the auction lands on the current view after gaining access.

### 3.2 Team setup

- The admin selects the number of teams, then enters a team name and its captain's name for each team.
- Require both names, trim surrounding whitespace, and flag duplicate team names so viewers can distinguish teams. Use a stable team identity for bids, budgets, and rosters.
- The admin can inspect team access and approve, decline, or revoke captain access from the room.
- After confirming setup, the admin can reveal and copy a separate code for each team under **Captain access**. Share these codes privately with the captains. Guests use the matching code to request a team in either public or private rooms. The private room's entry code grants viewing access.

### 3.3 Budgets and bids

| Setting | Requirement |
| --- | --- |
| Budget allocation | The admin chooses an equal starting budget for all teams or enters a starting budget for each team. |
| Unit | The admin selects one display unit for the entire room, with options such as Cr, Lakh, Million, and Units. Show it consistently on budgets, bids, sale prices, and results. |
| Base price | The admin sets one opening bid amount for every player in the room. |
| Bid increment | The admin sets one increment for every player in the room. Any bid after the opening bid raises the price by that amount. |
| Player limit | The admin sets the maximum number of players each team can buy. |
| Bidding timer | The admin sets a duration from 10 seconds to 60 minutes for each player. |

Require a starting budget for every team and positive amounts for the base price and increment. Each team's starting budget must cover its player limit at the base price, and total team slots must cover all imported players. A bid must leave enough to buy the team's remaining slots at the base price. Budget values are virtual and denominated directly in the chosen room unit. Display and calculate supported decimal amounts exactly.

### 3.4 Player CSV import

1. The admin uploads a CSV file and selects which header column contains player names. The app also reads optional `Age` and `Position` columns when present, leaving blank values empty.
2. Preview the extracted names and usable player count. Flag blank names and repeated names so the admin can review them. Trim surrounding whitespace, skip blank names, and allow the admin to review repeated entries before confirming. Two deliberately retained rows with the same name represent separate player entries.
3. Show an actionable error for an unreadable CSV, a missing header or selected column, or an import with zero usable names. Let the admin replace the file or choose a different column before confirmation.
4. Shuffle the approved list once when the setup is confirmed and persist that order for round one. Refreshing, restarting a session, or reconnecting preserves that order. A replacement player list requires a fresh review and confirmation before the auction starts.

Persist only the selected player names, optional ages and positions, and the app-generated information needed to run the auction. Other CSV fields and the original file are outside the stored player data.

### 3.5 Review and start

- Before confirming, the admin can review the room type, teams and captains, allocation mode and starting budgets, unit, base price, increment, and player names and count. Link back to the relevant setup step to make corrections.
- The admin confirms the configuration, then chooses how to start. Edits to confirmed auction settings before the start require another review. Lock teams, starting budgets, bid rules, and the player list once bidding starts.

| Start option | Behavior |
| --- | --- |
| Start now | The admin explicitly starts bidding and opens the first player. |
| Schedule a time | The admin sets a future date and time with a time zone. The lobby displays it, and the admin can reschedule or start early. The room stays in the lobby until the admin presses Start, even after the scheduled time arrives. |
| Start manually later | The room stays in the lobby with no scheduled time until the admin starts it. |

## 4. Live auction

### 4.1 Shared auction screen

Display the current player's name and optional age and position, round and progress, auction status, base price or next valid bid, highest accepted bid and leading team when present, remaining budget for each team, and recent bid history. Captains see the highest valid bid available to them on the current player and a list of players they have bought. Keep the screen usable on a phone for captains and on a larger display for an in-person event. Indicate pending bids, rejected bids, and reconnecting status clearly.

### 4.2 Hybrid bidding

- **In person.** When someone calls a bid, the admin selects the team and records the opening bid or next valid raise on its behalf. The admin can record a bid for a team even when its captain has no device connected.
- **Online.** An approved captain sees the amount before submitting a bid for their assigned team. They receive confirmation when the bid is accepted or an explanation if it is rejected.
- Both methods can be used at the same time in the same room. They share the same validation, live leader, bid history, and team budgets. Record the player, round, team, amount, ordering, and whether the admin or a captain submitted the accepted bid.

### 4.3 Bid rules

1. The first accepted bid equals the player's base price. Each subsequent accepted bid equals the highest accepted bid plus the configured increment.
2. Accept bids only for the current open player while the auction is live, before its timer expires, and from an authorized admin or captain. Reject bids above the selected team's remaining budget or protected budget for remaining slots, and reject bids after a team reaches its player limit.
3. Validate the player and amount against the latest saved state. If two devices submit the same next bid, accept one. Tell the other bidder that the price changed and show the new amount before they try again. Retries of an accepted action must preserve a single bid record.
4. Bids update the provisional leader. The winning team's budget changes only when the admin confirms the sale. Recording the sale, adding the player to the roster, and deducting the price happen together exactly once.

### 4.4 Admin controls and rounds

- The admin can pause and resume. A pause freezes the current player's timer, keeps accepted bids visible, and blocks new bids until the auction resumes.
- Each player's countdown starts when that player opens. At zero, bidding closes, while the admin still confirms **Sold** or **Unsold**. The admin can confirm a sale before the countdown ends.
- **Sold** shows the leading team and price for confirmation. It requires an accepted bid. If a higher bid arrives before confirmation completes, refresh the details and ask the admin to confirm the updated sale.
- **Unsold** is available only while the current player has zero accepted bids. Confirming it records the outcome and leaves budgets unchanged. If a bid is accepted before the confirmation completes, reject the confirmation and show the bid. A confirmed outcome closes the player to further bids.
- The admin advances to the next player after confirming the current outcome. At the end of each round, every unsold player returns in the next round. Players already sold retain their rosters and prices. Teams carry their remaining budgets forward, and each returning player opens at the base price with a fresh timer. Continue until every player is sold, then proceed to final review.

## 5. Final results

- After every player is sold, show the admin a final review with each team's roster, each player's purchase price, and each team's starting and remaining budgets.
- The admin explicitly confirms and publishes the results. Eligible room viewers can then reopen the room link to see the published results. Private room access rules still apply.
- Provide one CSV download of the published results with a summary row for every team and a row for every player. Include captains, starting and remaining budgets, player limits, final teams, sale prices, sale rounds, and the room unit. Escape exported text safely so spreadsheet apps treat player and team names as text.

## 6. Reliability, access, and usability

- Save the room configuration, current round and player, bids, budgets, and outcomes as durable state. On reconnect, load the latest saved state and resume live updates. Captain access in the same browser should survive an ordinary refresh or network interruption. A captain disconnect does not pause the timer automatically; the admin can pause manually.
- Enforce room access, captain assignment, and all admin or bidding permissions on the server, including live subscriptions and result access. Rate-limit attempts for private room codes and team codes. Keep both kinds of codes separate from the room link and expose team codes only to the room admin.
- Use the saved auction state as the authority for bids and sales. Invalid, duplicate, stale, or unauthorized actions should leave the state consistent and show the user what happened.
- Support keyboard navigation, visible focus, and text labels for status changes. Make the current price and leading team readable without relying on color alone. Preserve access to the current state while a device reconnects and clearly indicate when it is current again.

## 7. Hosting recommendation

**Recommended for V1** is Vercel for the web app and Supabase for shared Postgres storage and Realtime updates. The server or database transaction validates bids and sales before the live update is sent. Netlify can host the web app with the same Supabase backend. Render is an alternative if Auctionly needs to operate its own WebSocket server. [Vercel plans](https://vercel.com/docs/plans) · [Netlify server documentation](https://docs.netlify.com/build/server/real-time/) · [Supabase Realtime](https://supabase.com/features/realtime-broadcast-from-database) · [Render WebSockets](https://render.com/docs/websocket)

The framework, deployment plan, and development commands belong in the implementation plan after the product requirements are reviewed.

## 8. V1 acceptance criteria

| Scenario | Expected result |
| --- | --- |
| Public link and private room code | The public link opens the lobby. A private room rejects a missing or incorrect code and grants access with the correct code. |
| Captain code and approval | A viewer can request a team only with its code. Missing codes and codes belonging to a different team are rejected. The admin approves the request before the captain can bid for the assigned team. Revoked access loses bidding permission. |
| Equal and custom budgets | Equal allocation gives every team the same starting amount. Custom allocation preserves each team's amount. Both display the selected room unit throughout the auction. |
| Room-wide bid rules | Every player in every round opens at the same base price and uses the same increment. |
| CSV with extra fields, blanks, and duplicate names | The admin can select the name column, review the count and names, and identify blanks and duplicates. Optional Age and Position values follow the selected names; blank values remain empty. Other source columns are ignored. The saved shuffled order persists across refreshes. |
| Confirm and start | The admin can review and edit setup, then start immediately, schedule a time, or leave the room ready for a manual start. The lobby waits for an approved captain for every team and for the admin to start bidding. Approved captains see a separate waiting page without a player name. |
| Simultaneous in-person and online bidding | An admin-recorded bid and a captain bid can be accepted in sequence in the same room. Competing bids for the same amount produce one accepted bid, and viewers converge on the same leader and price. |
| Budget, roster, and timer checks | Bids that exceed a team's player limit, protected base-price budget, or remaining time are rejected. Pausing freezes the timer; resuming restores the remaining time. |
| Sale confirmation | The admin confirms the current leader and price. The player joins the winning team's roster and the budget is debited once, even if the confirmation is retried. |
| Unsold confirmation | The admin can mark a player unsold when the player has zero accepted bids. An accepted bid makes Unsold unavailable, including when the bid arrives during confirmation. |
| Repeat rounds | Every player marked unsold returns in the next round until sold. Teams keep their remaining funds and roster limits. |
| Reconnection | A captain who refreshes or reconnects in the same browser retains approved access and sees the latest player, bids, and budgets. |
| Final publication and export | The admin reviews and publishes after every player is sold. Eligible viewers see the same rosters, sale prices, and balances. The CSV includes every team and player. |

## 9. Admin accounts and sign-in

Organizers choose an email and password when they create an admin account. The app provisions the account and signs them in directly. Email serves as a sign-in identifier. Returning organizers enter their email and password. Save room ownership against the authenticated account ID so an admin can open **My rooms** from a new device and resume the saved auction. Check ownership before allowing admin actions. Password resets are handled by the project owner. [Supabase password sign-in](https://supabase.com/docs/guides/auth/passwords)

Verify that an organizer can create an account and access **My rooms** immediately, reopen a room in a fresh browser with their email and password, and receives an error for an incorrect password. A different account with the room link and code receives viewer access and can request captain access with a team code.

## 10. Room capacity

V1 has no specified capacity target. Exercise the live auction with a range of team counts, player imports, and simultaneous viewers, then use the observed results to inform any published limits.
