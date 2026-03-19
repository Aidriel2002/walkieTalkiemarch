import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import { Session } from "@supabase/supabase-js";
import { supabase, Profile } from "@/lib/supabase";
import { bootstrapAllBranchChannels, getUserBranchChannelId } from "@/hooks/use-channels";

const EULA_VERSION = "1.0";

interface AuthContextType {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  eulaAccepted: boolean | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  acceptEula: () => Promise<void>;
  declineEula: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [eulaAccepted, setEulaAccepted] = useState<boolean | null>(null);

  const fetchProfile = async (userId: string) => {
    const { data } = await supabase
      .from("profiles").select("*").eq("id", userId).single();
    if (data) setProfile(data as Profile);
    return data;
  };

  const checkEula = async (userId: string) => {
    const { data } = await supabase
      .from("eula_acceptances")
      .select("accepted")
      .eq("user_id", userId)
      .eq("version", EULA_VERSION)
      .single();
    setEulaAccepted(data?.accepted === true);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user) {
        Promise.all([fetchProfile(session.user.id), checkEula(session.user.id)])
          .finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session?.user) {
        fetchProfile(session.user.id);
        checkEula(session.user.id);
      } else {
        setProfile(null);
        setEulaAccepted(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string): Promise<{ error: string | null }> => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };
      if (!data.user) return { error: "Login failed. Try again." };

      const { data: profileData, error: profileError } = await supabase
        .from("profiles").select("*").eq("id", data.user.id).single();

      if (profileError || !profileData) { await supabase.auth.signOut(); return { error: "Could not fetch user profile." }; }
      if (profileData.status === "pending") { await supabase.auth.signOut(); return { error: "Account pending approval." }; }
      if (profileData.status === "banned" || profileData.status === "inactive") { await supabase.auth.signOut(); return { error: "Account deactivated. Contact support." }; }
      if (!profileData.is_active) { await supabase.auth.signOut(); return { error: "Account inactive." }; }

      await supabase.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", data.user.id);
      setProfile(profileData as Profile);
      await checkEula(data.user.id);

      // Auto-create branch/task channels in background (admin bootstraps all, staff gets theirs)
      if (profileData.role === "admin") {
        bootstrapAllBranchChannels().catch(console.error);
      } else {
        // Ensure staff is a member of their branch group channel
        // getUserBranchChannelId checks both profiles.branch_id AND kanban_branch_members
        getUserBranchChannelId(data.user.id).catch(console.error);
      }

      return { error: null };
    } catch {
      return { error: "An unexpected error occurred." };
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setEulaAccepted(null);
  };

  const acceptEula = async () => {
    if (!session?.user) return;
    await supabase.from("eula_acceptances").upsert(
      { user_id: session.user.id, accepted: true, accepted_at: new Date().toISOString(), version: EULA_VERSION },
      { onConflict: "user_id,version" }
    );
    setEulaAccepted(true);
  };

  const declineEula = async () => {
    if (!session?.user) return;
    await supabase.from("eula_acceptances").upsert(
      { user_id: session.user.id, accepted: false, accepted_at: null, version: EULA_VERSION },
      { onConflict: "user_id,version" }
    );
    setEulaAccepted(false);
    await signOut();
  };

  return (
    <AuthContext.Provider value={{ session, profile, loading, eulaAccepted, signIn, signOut, acceptEula, declineEula }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
