#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================
## Iteration 2 (main agent) — new features to test
user_problem_statement: Ordini con timeline simulata 90gg + messaggi automatici; caricamento fattura (AI) -> prodotti + ordine; white-label brand (admin); feed social Offerte (Meta, sample fallback)
backend:
  - task: "Orders timeline + auto messages (/api/orders, /api/notifications)"
    implemented: true
    working: "NA"
    file: "/app/backend/server.py"
  - task: "Invoice analyze/confirm (/api/invoices/analyze, /api/invoices/confirm), product update/delete"
    implemented: true
    working: "NA"
    file: "/app/backend/server.py"
  - task: "Brand settings (/api/brand GET public, PUT admin, /api/brand/upload, /api/brand/files/{f})"
    implemented: true
    working: "NA"
    file: "/app/backend/server.py"
  - task: "Social feed (/api/social/posts sample fallback, /api/social/config, /connect, /test)"
    implemented: true
    working: "NA"
    file: "/app/backend/server.py"
frontend:
  - task: "orders.tsx, order/[id].tsx, notifications.tsx, invoice-upload.tsx, admin.tsx tabs, admin-order-new.tsx, admin-brand.tsx, offerte.tsx social section, brand provider"
    implemented: true
    working: "NA"
    file: "/app/frontend/app/*"

## Iteration 3 (main agent) — new features to test
- Push notifications (Emergent relay): POST /api/register-push (auth), send_push on fresh order-phase messages, completion, maintenance reminders. EMERGENT_PUSH_KEY=placeholder → provider 401 → endpoint 500 expected in dev.
- Custom order phases: GET /api/brand.order_phases (9), PUT /api/brand {order_phases} (title/body/day editable; validation: all 9 keys, first day 0), order_view uses brand phases.
- Maintenance reminders: product_types[].maintenance_interval_months (default 6), GET /api/products → next_maintenance, maintenance_due; GET /api/notifications generates kind="maintenance" messages when due within 7 days; PUT /api/orders/{id} status=completato sets installed_at on invoice products.
- Frontend: admin-brand sections "Fasi del tracciamento ordine" (brand-phase-*), intervallo manutenzione chips (brand-type-interval-*); products show "Prossima manutenzione"; notifications maintenance → care-guides.

## Iteration 6 (main agent) — Multi-tenant, Stripe, QR, super admin
- Tenant scoping via ContextVar + ScopedDB (tenant_id auto su query/insert). Header X-Tenant (slug) per endpoint pubblici (/brand, /auth/login, /auth/register). Utente → tenant_id; superadmin senza tenant.
- 402 tenant_blocked su qualsiasi endpoint (tranne /auth/me, /auth/refresh, /billing/*, /tenants/me, /register-push) se tenant non attivo (pending/blocked). Blocco manuale super admin prevale.
- Endpoints: POST /auth/register-business, GET /t/{slug}, GET /t/{slug}/qr.png, GET /tenants/me, POST /billing/checkout {interval}, GET /billing/confirm?session_id, POST /billing/portal, GET /billing/status, POST /api/stripe/webhook, GET /platform/tenants, PATCH /platform/tenants/{id}, GET/PUT /platform/settings.
- Frontend: (auth)/welcome (codice azienda / registra azienda), (auth)/register-business, blocked, billing, billing-return, superadmin, my-qr; admin tab Offerte; brand gallery+whatsapp.

## Iteration 8 (main agent) — Stripe MOCK mode + Superadmin report
- STRIPE_API_KEY=mock (backend/.env) → STRIPE_MODE=mock: POST /api/billing/checkout returns {mock:true, url: PUBLIC_APP_URL/mock-checkout?session_id=mock_cs_…, amount_cents, interval, trial_days}. Frontend billing.tsx pushes /mock-checkout (simulated Stripe page) → POST /api/billing/mock/complete {session_id, outcome success|declined} → billing-return → GET /api/billing/confirm. Declined keeps tenant pending.
- POST /api/billing/simulate {event: paid|payment_failed|canceled} (tenant admin) and POST /api/platform/tenants/{id}/simulate (superadmin): non-live only. paid→active, payment_failed→past_due (blocked), canceled→canceled (blocked, sub removed).
- GET /api/platform/stats: mrr_cents, arr_cents, trial_mrr_cents, paying, trialing, exempt, blocked, pending, plans{month,year}, months[12]{month,label,tenants,clients}, signups_this_month, clients_this_month. GET /api/platform/settings now includes stripe_mode. tenant_public includes stripe_mode.
- Frontend: superadmin report toggle (super-report-toggle / super-report / report-mrr / report-chart), demo Stripe buttons per tenant (tenant-sim-<event>-<slug>); billing demo banner + sim controls (sim-paid/sim-failed/sim-canceled); mock-checkout screen (mock-pay / mock-decline / mock-cancel).

## Iteration 9 (main agent) — Keyboard UX, dynamic pricing, admin_status, telemetry
- register-business.tsx: KeyboardAvoidingView + TouchableWithoutFeedback(Keyboard.dismiss) + ScrollView flexGrow; fields rendered inline (no focus loss while typing).
- PATCH /api/platform/tenants/{id}: new fields custom_monthly_fee / custom_yearly_fee (EUR → cents), admin_status: auto|active|trial|paused (paused→manual_block; active→billing_exempt; trial→billing_status trialing 14d with stripe_subscription_id admin_trial_*; auto→reset). tenant_public exposes admin_status, custom_monthly_fee, custom_yearly_fee.
- POST /api/t/{slug}/hit {kind: qr_open|install|open, device_id} (public). tenant_devices (unique per tenant+device), tenant_events. users.last_seen_at updated hourly in get_current_user.
- GET /api/platform/tenants[].telemetry {qr_opens, installs, opens_30d, clients, active_clients_30d, interactions}; GET /api/platform/stats.telemetry totals.
- Frontend superadmin: fee presets (fee-preset-100/200/500/1000), status segmented control (tenant-status-<auto|active|trial|paused>-<slug>, Alert confirm), telemetry row (tenant-telemetry-<slug>), report telemetry KPIs. Removed old tenant-toggle / fee-exempt controls.
- Frontend telemetry hits from _layout (qr_open when ?tenant= in URL, install once per device, open) and welcome code entry.

## Iteration 10 (main agent, no E2E by user request) — Dual email system
- Backend: GET/PUT /api/brand/email (admin), POST /api/brand/email/test, GET /api/brand/email/log. Hooks: service request + referral → inbound email; order phase messages → outbound to client. Verified via curl: save, masked password, public /brand has no smtp.
- Frontend: admin-brand.tsx EmailSettingsSection (testIDs email-inbound, email-outbound, email-smtp-*, email-save, email-test).

## Iteration 11 (main agent) — Pricing 187 € / 15 days, /super-admin, unlimited automated messages
- Pricing model replaced: platform settings default_amount_cents=18700 + default_period_days=15 (auto-migrated); per-tenant amount_cents/period_days overrides (0 = default) + custom_amount_fee EUR alias; tenant_public has amount_cents, period_days, price_label, custom_amount_fee (monthly/yearly/billing_interval REMOVED). POST /api/billing/checkout no longer needs interval; returns amount_cents + period_days (mock) / Stripe recurring {interval:'day', interval_count: period}. Stats MRR = amount*30/period.
- Superadmin route renamed to /super-admin (old /superadmin redirects). Fee sheet: fee-amount, fee-period, presets fee-preset-100/187/250/500. Card shows "Tariffa: 187 € ogni 15 giorni".
- Billing screen: single plan card (plan-price, plan-period), no toggle. mock-checkout shows amount + "ogni N giorni".
- Automated messages: OrderPhaseIn.day no upper cap (ge=0), repeat_every_days per phase (0=once; else repeats every N days while order in_corso, keys phase#k). Brand recurring_message {enabled, every_days (ge=1, no cap), title, body} → messages followup#k every N days after completed_at/estimated_date indefinitely. Orders duration_days: ge=1, no cap. Admin UI: brand-phase-repeat-<key>, recurring-enabled/every/title/body, order-duration-custom.
