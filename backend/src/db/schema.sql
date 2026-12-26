PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  city        TEXT NOT NULL,
  cuisine     TEXT NOT NULL,
  description TEXT NOT NULL,
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  rating      REAL NOT NULL CHECK (rating >= 0 AND rating <= 5),
  open_hours  TEXT NOT NULL,
  is_open     INTEGER NOT NULL CHECK (is_open IN (0, 1)),
  price_band  INTEGER NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);

CREATE TABLE IF NOT EXISTS dishes (
  id            TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  veg_type      TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly INTEGER NOT NULL CHECK (jain_friendly IN (0, 1)),
  spice_level   INTEGER NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  price         INTEGER NOT NULL CHECK (price > 0),
  prep_minutes  INTEGER NOT NULL CHECK (prep_minutes > 0),
  rating        REAL NOT NULL CHECK (rating >= 0 AND rating <= 5)
);

CREATE TABLE IF NOT EXISTS dish_allergens (
  dish_id  TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  allergen TEXT NOT NULL CHECK (allergen IN (
    'dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'
  )),
  PRIMARY KEY (dish_id, allergen)
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  diet          TEXT NOT NULL DEFAULT 'nonveg' CHECK (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
  default_city  TEXT NOT NULL DEFAULT 'Bengaluru',
  budget_limit  INTEGER CHECK (budget_limit IS NULL OR budget_limit > 0),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_allergens (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  allergen TEXT NOT NULL CHECK (allergen IN (
    'dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'
  )),
  PRIMARY KEY (user_id, allergen)
);

CREATE TABLE IF NOT EXISTS user_addresses (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  address_line TEXT NOT NULL,
  city         TEXT NOT NULL,
  lat          REAL NOT NULL,
  lng          REAL NOT NULL,
  is_default   INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS carts (
  id            TEXT PRIMARY KEY,
  user_id       TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cart_items (
  id       TEXT PRIMARY KEY,
  cart_id  TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id  TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  UNIQUE (cart_id, dish_id)
);

CREATE TABLE IF NOT EXISTS order_confirmations (
  id                      TEXT PRIMARY KEY,
  user_id                 TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id           TEXT NOT NULL REFERENCES restaurants(id),
  address_id              TEXT NOT NULL REFERENCES user_addresses(id),
  cart_snapshot_json      TEXT NOT NULL,
  cart_hash               TEXT NOT NULL,
  subtotal                INTEGER NOT NULL,
  delivery_fee            INTEGER NOT NULL,
  tax                     INTEGER NOT NULL,
  total_amount            INTEGER NOT NULL,
  estimated_eta_mins      INTEGER NOT NULL,
  requires_high_value_ack INTEGER NOT NULL CHECK (requires_high_value_ack IN (0, 1)),
  high_value_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (high_value_acknowledged IN (0, 1)),
  expires_at              TEXT NOT NULL,
  used_at                 TEXT,
  created_at              TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                        TEXT PRIMARY KEY,
  user_id                   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id             TEXT NOT NULL REFERENCES restaurants(id),
  restaurant_name           TEXT NOT NULL,
  address_id                TEXT NOT NULL REFERENCES user_addresses(id),
  confirmation_id           TEXT UNIQUE NOT NULL REFERENCES order_confirmations(id),
  status                    TEXT NOT NULL CHECK (status IN (
    'PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
  )),
  subtotal                  INTEGER NOT NULL,
  delivery_fee              INTEGER NOT NULL,
  tax                       INTEGER NOT NULL,
  total_amount              INTEGER NOT NULL,
  estimated_eta_mins        INTEGER NOT NULL,
  delivery_address_snapshot TEXT NOT NULL,
  status_history_json       TEXT NOT NULL,
  created_at                TEXT NOT NULL,
  updated_at                TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id    TEXT NOT NULL REFERENCES dishes(id),
  dish_name  TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  quantity   INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_restaurants_city_open ON restaurants(city, is_open);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine   ON restaurants(cuisine);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant     ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg_jain_price ON dishes(veg_type, jain_friendly, price);
CREATE INDEX IF NOT EXISTS idx_dish_allergens_name   ON dish_allergens(allergen, dish_id);
CREATE INDEX IF NOT EXISTS idx_user_addresses_user   ON user_addresses(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_created   ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_confirmations_user    ON order_confirmations(user_id, expires_at);

CREATE TABLE IF NOT EXISTS conversations (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content         TEXT NOT NULL,
  tool_trace_json TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_messages_conv ON conversation_messages(conversation_id, created_at ASC);
