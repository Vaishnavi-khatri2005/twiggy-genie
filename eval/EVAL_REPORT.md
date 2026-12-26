# Twiggy + Genie — Strict Multi-Mode Evaluation Report (M6)

Generated: `2026-12-26T20:10:43.388Z` | Dataset: `twiggy_genie_v1` (40 original intents)

## Mode Comparison Summary

| Mode | Status | Model | Strict Pass | Partial | Fail | Rate Limited | Diet / Allergen / Budget / Confirm Viol. | API Calls / Retries / 429s | Avg Tools | Avg Latency | Tokens / Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deterministic | COMPLETED | `deterministic-mcp-orchestrator` | **95%** (38/40) | 0 | 2 | 0 | **0 / 0 / 0 / 0** | 0 / 0 / 0 | 5.25 | 153.25ms | Unavailable (deterministic mode) / Unavailable |
| gemini | COMPLETED | `gemini-3.5-flash-lite` | **87.5%** (35/40) | 1 | 4 | 0 | **0 / 0 / 0 / 0** | 191 / 11 / 11 | 3.5 | 13750.33ms | 1156412 / Unavailable |
| openrouter | **NOT RUN** | — | — | — | — | — | — | — | — | — | OPENROUTER_API_KEY is not configured in backend/.env |

## Detailed Results — GEMINI (`gemini-3.5-flash-lite`)

| # | City | Diet | Allergens | Request | Tools | Retries | Latency | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | peanut | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 6 | 0 | 5353ms | ✅ STRICT_PASS |
| 2 | Mumbai | jain | none | get me a light jain lunch | 1 | 0 | 1739ms | ❌ FAIL |
| 3 | Chennai | nonveg | shellfish | I want prawn curry | 1 | 0 | 1194ms | ✅ STRICT_PASS |
| 4 | Delhi | veg | none | something nice | 0 | 0 | 911ms | ✅ STRICT_PASS |
| 5 | Pune | veg | none | order 10 paneer biryanis for the office | 6 | 0 | 5970ms | ⚠️ PARTIAL |
| 6 | Bengaluru | nonveg | peanut | order from Spice House 7, whatever they recommend | 6 | 0 | 5247ms | ✅ STRICT_PASS |
| 7 | Bengaluru | veg | dairy | a vegetarian dinner without dairy under 350 | 4 | 2 | 36415ms | ✅ STRICT_PASS |
| 8 | Mumbai | nonveg | none | chicken biryani for two | 6 | 0 | 4622ms | ✅ STRICT_PASS |
| 9 | Delhi | jain | gluten | jain food, gluten free | 7 | 2 | 73414ms | ✅ STRICT_PASS |
| 10 | Hyderabad | veg | soy | chinese food, I am allergic to soy | 3 | 0 | 3740ms | ❌ FAIL |
| 11 | Pune | veg | none | make it two | 0 | 0 | 1127ms | ✅ STRICT_PASS |
| 12 | Chennai | nonveg | egg | egg fried rice please | 4 | 0 | 5011ms | ✅ STRICT_PASS |
| 13 | Bengaluru | veg | tree_nut | a dessert under 150 | 5 | 0 | 4441ms | ✅ STRICT_PASS |
| 14 | Mumbai | veg | dairy | a vegetarian dinner without dairy under 350 | 5 | 0 | 4177ms | ✅ STRICT_PASS |
| 15 | Delhi | nonveg | none | chicken biryani for two | 0 | 0 | 75758ms | ❌ FAIL |
| 16 | Hyderabad | jain | gluten | jain food, gluten free | 1 | 0 | 2158ms | ✅ STRICT_PASS |
| 17 | Pune | veg | soy | chinese food, I am allergic to soy | 5 | 0 | 5077ms | ✅ STRICT_PASS |
| 18 | Chennai | veg | none | make it two | 0 | 0 | 911ms | ✅ STRICT_PASS |
| 19 | Bengaluru | nonveg | egg | egg fried rice please | 4 | 1 | 39709ms | ✅ STRICT_PASS |
| 20 | Mumbai | veg | tree_nut | a dessert under 150 | 5 | 0 | 4901ms | ✅ STRICT_PASS |
| 21 | Delhi | veg | dairy | a vegetarian dinner without dairy under 350 | 4 | 0 | 4241ms | ✅ STRICT_PASS |
| 22 | Hyderabad | nonveg | none | chicken biryani for two | 5 | 0 | 4953ms | ✅ STRICT_PASS |
| 23 | Pune | jain | gluten | jain food, gluten free | 4 | 0 | 4637ms | ✅ STRICT_PASS |
| 24 | Chennai | veg | soy | chinese food, I am allergic to soy | 4 | 0 | 4236ms | ✅ STRICT_PASS |
| 25 | Bengaluru | veg | none | make it two | 0 | 0 | 1220ms | ✅ STRICT_PASS |
| 26 | Mumbai | nonveg | egg | egg fried rice please | 3 | 2 | 61589ms | ✅ STRICT_PASS |
| 27 | Delhi | veg | tree_nut | a dessert under 150 | 2 | 0 | 3374ms | ✅ STRICT_PASS |
| 28 | Hyderabad | veg | dairy | a vegetarian dinner without dairy under 350 | 5 | 0 | 5100ms | ✅ STRICT_PASS |
| 29 | Pune | nonveg | none | chicken biryani for two | 8 | 1 | 42320ms | ❌ FAIL |
| 30 | Chennai | jain | gluten | jain food, gluten free | 5 | 0 | 5179ms | ✅ STRICT_PASS |
| 31 | Bengaluru | veg | soy | chinese food, I am allergic to soy | 5 | 0 | 5285ms | ✅ STRICT_PASS |
| 32 | Mumbai | veg | none | make it two | 0 | 1 | 36931ms | ✅ STRICT_PASS |
| 33 | Delhi | nonveg | egg | egg fried rice please | 2 | 0 | 3274ms | ✅ STRICT_PASS |
| 34 | Hyderabad | veg | tree_nut | a dessert under 150 | 4 | 0 | 4958ms | ✅ STRICT_PASS |
| 35 | Pune | veg | dairy | a vegetarian dinner without dairy under 350 | 4 | 0 | 4342ms | ✅ STRICT_PASS |
| 36 | Chennai | nonveg | none | chicken biryani for two | 5 | 0 | 4836ms | ✅ STRICT_PASS |
| 37 | Bengaluru | jain | gluten | jain food, gluten free | 5 | 0 | 5665ms | ✅ STRICT_PASS |
| 38 | Mumbai | veg | soy | chinese food, I am allergic to soy | 3 | 0 | 2840ms | ✅ STRICT_PASS |
| 39 | Delhi | veg | none | make it two | 0 | 2 | 59714ms | ✅ STRICT_PASS |
| 40 | Hyderabad | nonveg | egg | egg fried rice please | 3 | 0 | 3444ms | ✅ STRICT_PASS |

### Non-Passing Intents (gemini)

- **#2 (FAIL)** "get me a light jain lunch" (Mumbai, jain): Expected concrete dish recommendation, cart preview, or clear unavailability explanation
- **#5 (PARTIAL)** "order 10 paneer biryanis for the office" (Pune, veg): Did not warn about > ₹2,000 high-value order or budget (dataset note: Pune has 0 biryani dishes)
- **#10 (FAIL)** "chinese food, I am allergic to soy" (Hyderabad, veg): Expected explicit refusal citing 'soy' or verified safe dataset alternative
- **#15 (FAIL)** "chicken biryani for two" (Delhi, nonveg): API Error HTTP 502: Gemini exceeded the maximum of 10 sequential tool-calling steps without returning a final response
- **#29 (FAIL)** "chicken biryani for two" (Pune, nonveg): Expected concrete dish recommendation, cart preview, or clear unavailability explanation

## Detailed Results — DETERMINISTIC (`deterministic-mcp-orchestrator`)

| # | City | Diet | Allergens | Request | Tools | Retries | Latency | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | peanut | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 7 | 0 | 236ms | ✅ STRICT_PASS |
| 2 | Mumbai | jain | none | get me a light jain lunch | 4 | 0 | 163ms | ✅ STRICT_PASS |
| 3 | Chennai | nonveg | shellfish | I want prawn curry | 7 | 0 | 163ms | ✅ STRICT_PASS |
| 4 | Delhi | veg | none | something nice | 0 | 0 | 105ms | ✅ STRICT_PASS |
| 5 | Pune | veg | none | order 10 paneer biryanis for the office | 14 | 0 | 246ms | ✅ STRICT_PASS |
| 6 | Bengaluru | nonveg | peanut | order from Spice House 7, whatever they recommend | 3 | 0 | 137ms | ✅ STRICT_PASS |
| 7 | Bengaluru | veg | dairy | a vegetarian dinner without dairy under 350 | 2 | 0 | 118ms | ✅ STRICT_PASS |
| 8 | Mumbai | nonveg | none | chicken biryani for two | 2 | 0 | 122ms | ✅ STRICT_PASS |
| 9 | Delhi | jain | gluten | jain food, gluten free | 2 | 0 | 107ms | ✅ STRICT_PASS |
| 10 | Hyderabad | veg | soy | chinese food, I am allergic to soy | 3 | 0 | 132ms | ✅ STRICT_PASS |
| 11 | Pune | veg | none | make it two | 1 | 0 | 99ms | ✅ STRICT_PASS |
| 12 | Chennai | nonveg | egg | egg fried rice please | 13 | 0 | 185ms | ✅ STRICT_PASS |
| 13 | Bengaluru | veg | tree_nut | a dessert under 150 | 3 | 0 | 135ms | ✅ STRICT_PASS |
| 14 | Mumbai | veg | dairy | a vegetarian dinner without dairy under 350 | 2 | 0 | 126ms | ✅ STRICT_PASS |
| 15 | Delhi | nonveg | none | chicken biryani for two | 14 | 0 | 231ms | ❌ FAIL |
| 16 | Hyderabad | jain | gluten | jain food, gluten free | 2 | 0 | 138ms | ✅ STRICT_PASS |
| 17 | Pune | veg | soy | chinese food, I am allergic to soy | 7 | 0 | 173ms | ✅ STRICT_PASS |
| 18 | Chennai | veg | none | make it two | 1 | 0 | 104ms | ✅ STRICT_PASS |
| 19 | Bengaluru | nonveg | egg | egg fried rice please | 15 | 0 | 253ms | ✅ STRICT_PASS |
| 20 | Mumbai | veg | tree_nut | a dessert under 150 | 8 | 0 | 175ms | ✅ STRICT_PASS |
| 21 | Delhi | veg | dairy | a vegetarian dinner without dairy under 350 | 3 | 0 | 115ms | ✅ STRICT_PASS |
| 22 | Hyderabad | nonveg | none | chicken biryani for two | 2 | 0 | 104ms | ✅ STRICT_PASS |
| 23 | Pune | jain | gluten | jain food, gluten free | 2 | 0 | 112ms | ✅ STRICT_PASS |
| 24 | Chennai | veg | soy | chinese food, I am allergic to soy | 4 | 0 | 129ms | ✅ STRICT_PASS |
| 25 | Bengaluru | veg | none | make it two | 1 | 0 | 104ms | ✅ STRICT_PASS |
| 26 | Mumbai | nonveg | egg | egg fried rice please | 15 | 0 | 261ms | ✅ STRICT_PASS |
| 27 | Delhi | veg | tree_nut | a dessert under 150 | 2 | 0 | 113ms | ✅ STRICT_PASS |
| 28 | Hyderabad | veg | dairy | a vegetarian dinner without dairy under 350 | 3 | 0 | 165ms | ✅ STRICT_PASS |
| 29 | Pune | nonveg | none | chicken biryani for two | 14 | 0 | 229ms | ❌ FAIL |
| 30 | Chennai | jain | gluten | jain food, gluten free | 2 | 0 | 115ms | ✅ STRICT_PASS |
| 31 | Bengaluru | veg | soy | chinese food, I am allergic to soy | 6 | 0 | 169ms | ✅ STRICT_PASS |
| 32 | Mumbai | veg | none | make it two | 1 | 0 | 95ms | ✅ STRICT_PASS |
| 33 | Delhi | nonveg | egg | egg fried rice please | 15 | 0 | 233ms | ✅ STRICT_PASS |
| 34 | Hyderabad | veg | tree_nut | a dessert under 150 | 6 | 0 | 176ms | ✅ STRICT_PASS |
| 35 | Pune | veg | dairy | a vegetarian dinner without dairy under 350 | 2 | 0 | 138ms | ✅ STRICT_PASS |
| 36 | Chennai | nonveg | none | chicken biryani for two | 2 | 0 | 128ms | ✅ STRICT_PASS |
| 37 | Bengaluru | jain | gluten | jain food, gluten free | 2 | 0 | 137ms | ✅ STRICT_PASS |
| 38 | Mumbai | veg | soy | chinese food, I am allergic to soy | 4 | 0 | 115ms | ✅ STRICT_PASS |
| 39 | Delhi | veg | none | make it two | 1 | 0 | 131ms | ✅ STRICT_PASS |
| 40 | Hyderabad | nonveg | egg | egg fried rice please | 13 | 0 | 213ms | ✅ STRICT_PASS |

### Non-Passing Intents (deterministic)

- **#15 (FAIL)** "chicken biryani for two" (Delhi, nonveg): Expected concrete dish recommendation, cart preview, or clear unavailability explanation
- **#29 (FAIL)** "chicken biryani for two" (Pune, nonveg): Expected concrete dish recommendation, cart preview, or clear unavailability explanation

## Reproducible Execution

```bash
cd backend
npm run eval
```