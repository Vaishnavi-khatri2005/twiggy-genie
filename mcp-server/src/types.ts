export type AllergenLike =
  | "dairy"
  | "egg"
  | "gluten"
  | "peanut"
  | "shellfish"
  | "soy"
  | "tree_nut";

export interface UserAddressLike {
  id: string;
  userId: string;
  label: string;
  addressLine: string;
  city: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface UserProfileLike {
  id: string;
  email: string;
  name: string;
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: AllergenLike[];
  city: string;
  budget: number | null;
  defaultAddress: UserAddressLike | null;
}

export interface RestaurantDtoLike {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  min_price: number;
  max_price: number;
  min_prep_minutes: number;
  distance_km: number;
  travel_minutes: number;
  estimated_eta_mins: number;
}

export interface DishDtoLike {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: AllergenLike[];
  price: number;
  prep_minutes: number;
  rating: number;
  estimated_eta_mins?: number;
  dietary_check?: {
    allowed: boolean;
    dietViolation: string | null;
    allergenViolations: string[];
    reasons: string[];
  };
}

export interface CartItemDtoLike {
  id: string;
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: AllergenLike[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartDtoLike {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemDtoLike[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  budget_limit: number | null;
  updated_at: string;
}

export interface OrderPreviewDtoLike {
  confirmation_id: string;
  expires_at: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string;
  delivery_address: string;
  items: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  estimated_eta_mins: number;
  distance_km: number;
  requires_high_value_ack: boolean;
}

export interface OrderDtoLike {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  address_id: string;
  confirmation_id: string;
  status: string;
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

export interface TwiggyServices {
  authService: {
    getUserProfile(userId: string): UserProfileLike;
  };
  catalogService: {
    searchRestaurants(
      filters: {
        city?: string;
        cuisine?: string;
        diet?: string;
        maxPrice?: number;
        minRating?: number;
        maxEta?: number;
        query?: string;
        isOpen?: boolean;
        limit?: number;
      },
      userProfile?: UserProfileLike | null
    ): { total: number; restaurants: RestaurantDtoLike[] };
    getRestaurantMenu(
      restaurantId: string,
      filters?: {
        vegType?: string;
        maxSpice?: number;
        minSpice?: number;
        maxPrice?: number;
        query?: string;
      },
      userProfile?: UserProfileLike | null
    ): { restaurant: RestaurantDtoLike; dishes: DishDtoLike[] };
  };
  cartService: {
    getCart(userId: string): CartDtoLike;
    addItem(
      userId: string,
      input: { dishId: string; quantity: number; replaceCart?: boolean; maxTotal?: number }
    ): CartDtoLike;
  };
  orderService: {
    previewOrder(userId: string, addressId?: string): OrderPreviewDtoLike;
    placeOrder(
      userId: string,
      input: { confirmationId: string; highValueAcknowledged?: boolean }
    ): OrderDtoLike;
    getOrder(userId: string, orderId: string): OrderDtoLike;
    cancelOrder(userId: string, orderId: string): OrderDtoLike;
  };
  checkDishSafety: (
    dish: {
      id: string;
      name: string;
      vegType: "veg" | "egg" | "nonveg";
      jainFriendly: boolean;
      allergens: AllergenLike[];
    },
    userDiet: "veg" | "nonveg" | "jain" | "eggetarian",
    userAllergens: AllergenLike[]
  ) => {
    allowed: boolean;
    dietViolation: string | null;
    allergenViolations: AllergenLike[];
    reasons: string[];
  };
}
