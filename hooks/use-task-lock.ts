import { useState, useEffect, useRef, useCallback } from "react";
import { AppState, AppStateStatus, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";

const LOCK_KEY = "walkie:locked_task";
const OFFLINE_LOG_KEY = (taskId: string) => `walkie:offline_log:${taskId}`;

export interface LockedTask {
  taskId: string;
  taskTitle: string;
  siteName: string | null;
  siteLocation: { lat: number; lng: number; address: string } | null;
  startedAt: string;
}

export function useTaskLock() {
  const { profile, session } = useAuth();
  const [lockedTask, setLockedTask] = useState<LockedTask | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const locationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const offlineTimestampRef = useRef<string | null>(null);

  // On mount: restore lock from AsyncStorage (handles phone restart)
  useEffect(() => {
    AsyncStorage.getItem(LOCK_KEY).then((raw) => {
      if (raw) {
        try {
          const task: LockedTask = JSON.parse(raw);
          setLockedTask(task);
        } catch {}
      }
    });
  }, []);

  // Monitor network connectivity
  useEffect(() => {
    const checkOnline = () => {
      // Use fetch ping as network check (NetInfo alternative)
      fetch("https://www.google.com/favicon.ico", { method: "HEAD", cache: "no-cache" })
        .then(() => {
          if (!isOnline) {
            setIsOnline(true);
            if (lockedTask) flushOfflineLog(lockedTask.taskId);
          }
        })
        .catch(() => {
          if (isOnline) {
            setIsOnline(false);
            if (lockedTask) {
              logOfflineEvent(lockedTask.taskId, "offline");
            }
          }
        });
    };

    const interval = setInterval(checkOnline, 5000);
    return () => clearInterval(interval);
  }, [isOnline, lockedTask]);

  // Monitor AppState for phone off detection
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (nextState: AppStateStatus) => {
      if (lockedTask) {
        if (appStateRef.current === "active" && nextState === "background") {
          // App going to background — record timestamp in local storage
          offlineTimestampRef.current = new Date().toISOString();
          await AsyncStorage.setItem(
            OFFLINE_LOG_KEY(lockedTask.taskId),
            JSON.stringify({ event: "phone_off", at: offlineTimestampRef.current })
          );
        } else if (nextState === "active" && offlineTimestampRef.current) {
          // App came back — record phone_on and sync
          const offAt = offlineTimestampRef.current;
          offlineTimestampRef.current = null;
          await AsyncStorage.removeItem(OFFLINE_LOG_KEY(lockedTask.taskId));
          if (session?.user && isOnline) {
            await supabase.from("task_offline_log").insert([
              { task_id: lockedTask.taskId, user_id: session.user.id, event: "phone_off", recorded_at: offAt },
              { task_id: lockedTask.taskId, user_id: session.user.id, event: "phone_on",  recorded_at: new Date().toISOString() },
            ]);
          }
        }
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, [lockedTask, session, isOnline]);

  // Location tracking while locked
  const startLocationTracking = useCallback(async (taskId: string) => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return;

    if (locationIntervalRef.current) clearInterval(locationIntervalRef.current);

    const sendLocation = async () => {
      if (!session?.user) return;
      try {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        await supabase.from("staff_locations").upsert({
          user_id:     session.user.id,
          task_id:     taskId,
          latitude:    loc.coords.latitude,
          longitude:   loc.coords.longitude,
          accuracy:    loc.coords.accuracy,
          is_online:   true,
          recorded_at: new Date().toISOString(),
        }, { onConflict: "user_id,task_id" });
      } catch {}
    };

    sendLocation();
    locationIntervalRef.current = setInterval(sendLocation, 30000); // every 30s
  }, [session]);

  const stopLocationTracking = useCallback(async (taskId: string) => {
    if (locationIntervalRef.current) {
      clearInterval(locationIntervalRef.current);
      locationIntervalRef.current = null;
    }
    if (session?.user) {
      await supabase.from("staff_locations").upsert({
        user_id:   session.user.id,
        task_id:   taskId,
        is_online: false,
        recorded_at: new Date().toISOString(),
      }, { onConflict: "user_id,task_id" });
    }
  }, [session]);

  const lockTask = useCallback(async (task: LockedTask) => {
    await AsyncStorage.setItem(LOCK_KEY, JSON.stringify(task));
    setLockedTask(task);
    startLocationTracking(task.taskId);
  }, [startLocationTracking]);

  const unlockTask = useCallback(async () => {
    if (lockedTask) {
      await stopLocationTracking(lockedTask.taskId);
      await AsyncStorage.removeItem(LOCK_KEY);
    }
    setLockedTask(null);
  }, [lockedTask, stopLocationTracking]);

  const logOfflineEvent = async (taskId: string, event: string) => {
    const q = await AsyncStorage.getItem(`walkie:queue:${taskId}`) ?? "[]";
    const queue = JSON.parse(q);
    queue.push({ event, at: new Date().toISOString() });
    await AsyncStorage.setItem(`walkie:queue:${taskId}`, JSON.stringify(queue));
  };

  const flushOfflineLog = async (taskId: string) => {
    if (!session?.user) return;
    const q = await AsyncStorage.getItem(`walkie:queue:${taskId}`) ?? "[]";
    const queue: { event: string; at: string }[] = JSON.parse(q);
    if (!queue.length) return;
    await supabase.from("task_offline_log").insert(
      queue.map((item) => ({ task_id: taskId, user_id: session.user.id, event: item.event, recorded_at: item.at }))
    );
    await AsyncStorage.removeItem(`walkie:queue:${taskId}`);
  };

  return { lockedTask, lockTask, unlockTask, isOnline };
}
