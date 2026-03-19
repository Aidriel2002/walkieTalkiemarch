import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// Use localStorage on web, AsyncStorage on native
const storage =
  Platform.OS === "web"
    ? {
        getItem: (key: string) =>
          Promise.resolve(
            typeof localStorage !== "undefined"
              ? localStorage.getItem(key)
              : null
          ),
        setItem: (key: string, value: string) => {
          if (typeof localStorage !== "undefined")
            localStorage.setItem(key, value);
          return Promise.resolve();
        },
        removeItem: (key: string) => {
          if (typeof localStorage !== "undefined")
            localStorage.removeItem(key);
          return Promise.resolve();
        },
      }
    : AsyncStorage;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export type UserRole = "admin" | "staff" | "user";
export type UserStatus = "pending" | "active" | "inactive" | "banned";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  status: UserStatus;
  avatar_url: string | null;
  is_active: boolean | null;
  last_seen_at: string | null;
  created_at: string | null;
  branch_id: string | null;
}

export interface EulaAcceptance {
  id: string;
  user_id: string;
  accepted: boolean;
  accepted_at: string | null;
  version: string;
}

export interface Channel {
  id: string;
  name: string;
  task_id: string | null;
  branch_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface SosAlert {
  id: string;
  user_id: string;
  branch_id: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  message: string;
  resolved: boolean;
  created_at: string;
}
