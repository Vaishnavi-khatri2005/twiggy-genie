export type Diet = "veg" | "nonveg" | "jain" | "eggetarian";
export type Allergen =
  | "dairy"
  | "egg"
  | "gluten"
  | "peanut"
  | "shellfish"
  | "soy"
  | "tree_nut";

export const ALL_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const ALL_DIETS: Array<{ value: Diet; label: string }> = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
];

export const ALL_ALLERGENS: Array<{ value: Allergen; label: string }> = [
  { value: "peanut", label: "Peanuts" },
  { value: "tree_nut", label: "Tree Nuts" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];

export interface UserAddress {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: Diet;
  allergens: Allergen[];
  city: string;
  budget: number | null;
  defaultAddress: UserAddress | null;
  addresses: UserAddress[];
}

export interface CartItem {
  id?: string;
  cart_item_id?: string;
  dish_id: string;
  name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  allergens?: string[];
}

export interface Cart {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee?: number;
  delivery_charges?: number;
  tax: number;
  total: number;
  budget_limit: number | null;
}

export interface ToolTraceEntry {
  tool: string;
  arguments: Record<string, unknown>;
  status: "running" | "success" | "error";
  summary: string;
  durationMs: number;
  isError: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tool_trace: ToolTraceEntry[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface Order {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status:
    | "PLACED"
    | "ACCEPTED"
    | "PREPARING"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED";
  items: Array<{
    id: string;
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  delivery_address_snapshot: string;
  status_history: Array<{
    status: string;
    timestamp: string;
    note: string;
  }>;
  created_at: string;
  updated_at: string;
}
