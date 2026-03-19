import { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import SosButton from "@/components/SosButton";

function RootLayoutNav() {
  const { session, profile, loading, eulaAccepted } = useAuth();
  const segments = useSegments();
  const router   = useRouter();
  const insets   = useSafeAreaInsets();

  const inAuth  = segments[0] === "(auth)";
  const inEula  = segments[0] === "(eula)";
  const inAdmin = segments[0] === "(admin)";
  const inStaff = segments[0] === "(staff)";
  const inApp   = inAdmin || inStaff;

  useEffect(() => {
    if (loading) return;

    // Not signed in → login
    if (!session || !profile) {
      if (!inAuth) router.replace("/(auth)/login");
      return;
    }

    // Signed in but EULA not yet accepted → EULA screen
    if (eulaAccepted === false || eulaAccepted === null) {
      if (!inEula) router.replace("/(eula)");
      return;
    }

    // EULA accepted → route by role
    if (profile.role === "admin") {
      if (!inAdmin) router.replace("/(admin)/dashboard");
    } else {
      if (!inStaff) router.replace("/(staff)/dashboard");
    }
  }, [session, profile, loading, eulaAccepted]);

  return (
    <View style={styles.root}>
      <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(eula)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="(staff)" />
      </Stack>

      {/* Global SOS button — shown only when inside the app (not auth/eula) */}
      {inApp && session && profile && (
        <View style={[styles.sosContainer, { top: insets.top + 12 }]}>
          <SosButton />
        </View>
      )}

      <StatusBar style="light" />
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RootLayoutNav />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  sosContainer: {
    position: "absolute",
    right: 16,
    zIndex: 999,
    alignItems: "center",
  },
});
