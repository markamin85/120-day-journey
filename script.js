import { mountPanel, localCheckbox, panelOpen } from "./pause/bridge.js?v=mobile3";

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";

import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  collection,
  onSnapshot,
  runTransaction,
  query,
  orderBy,
  documentId,
  startAt,
  endBefore
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";

// -------------------------
// FIREBASE CONFIGURATION
// -------------------------

const firebaseConfig = {
  apiKey: "AIzaSyDTRC9byQ7TlfPXt0B_JwAxrJe8KcS3yXM",
  authDomain: "day-journey-5d91e.firebaseapp.com",
  projectId: "day-journey-5d91e",
  storageBucket: "day-journey-5d91e.firebasestorage.app",
  messagingSenderId: "159472568464",
  appId: "1:159472568464:web:7a7e227275bdc5e7faf015"
};

// -------------------------
// INITIALIZE FIREBASE
// -------------------------

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// -------------------------
// SETTINGS
// -------------------------

const TOTAL_DAYS = 60;

const START_YEAR = 2026;

// January = 0, September = 8, November = 10
const START_MONTH = 10;
const START_DAY = 11;

// -------------------------
// CREATE START DATE
// -------------------------

const startDate = new Date(
  START_YEAR,
  START_MONTH,
  START_DAY
);

// -------------------------
// CALCULATE END DATE
// -------------------------

const endDate = new Date(startDate);

endDate.setDate(
  endDate.getDate() + TOTAL_DAYS - 1
);

// -------------------------
// GET TODAY'S DATE
// -------------------------

const today = new Date();

// -------------------------
// CONVERT DATES TO UTC
// -------------------------

const startUTC = Date.UTC(
  startDate.getFullYear(),
  startDate.getMonth(),
  startDate.getDate()
);

const todayUTC = Date.UTC(
  today.getFullYear(),
  today.getMonth(),
  today.getDate()
);

// -------------------------
// CALCULATE JOURNEY DAYS
// -------------------------

const millisecondsPerDay =
  1000 * 60 * 60 * 24;

let daysElapsed = Math.floor(
  (todayUTC - startUTC) / millisecondsPerDay
);

if (daysElapsed < 0) {
  daysElapsed = 0;
}

if (daysElapsed > TOTAL_DAYS) {
  daysElapsed = TOTAL_DAYS;
}

const currentDay = Math.min(
  daysElapsed + 1,
  TOTAL_DAYS
);

const percentage =
  (daysElapsed / TOTAL_DAYS) * 100;

const daysRemaining =
  TOTAL_DAYS - daysElapsed;

// -------------------------
// FORMAT DATES
// -------------------------

const dateOptions = {
  month: "long",
  day: "numeric",
  year: "numeric"
};

// -------------------------
// DISPLAY JOURNEY INFORMATION
// -------------------------

document.getElementById("startDate").textContent =
  "Start: " +
  startDate.toLocaleDateString("en-US", dateOptions);

document.getElementById("endDate").textContent =
  "Day " + TOTAL_DAYS + ": " +
  endDate.toLocaleDateString("en-US", dateOptions);

document.getElementById("day").textContent =
  "Day " + currentDay + " of " + TOTAL_DAYS;

document.getElementById("percentage").textContent =
  percentage.toFixed(1) + "% Complete";

document.getElementById("remaining").textContent =
  daysRemaining + " Days Remaining";

document.getElementById("finishLabel").textContent =
  "DAY " + TOTAL_DAYS;

// -------------------------
// UPDATE ROAD AND WALKER
// -------------------------

document.getElementById("roadProgress").style.width =
  percentage + "%";

document.getElementById("walker").style.left =
  percentage + "%";

// -------------------------
// GOOGLE SIGN-IN
// -------------------------

const signInButton =
  document.getElementById("signInButton");

const userStatus =
  document.getElementById("userStatus");

signInButton.addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    userStatus.textContent = error.code === "auth/popup-blocked"
      ? "Sign-in was blocked. Allow the sign-in pop-up for this site and try again."
      : "Sign-in did not finish. Open the dashboard in a regular Safari or browser tab and try again.";
  }
});

// -------------------------
// CHECK SIGN-IN STATUS
// -------------------------

onAuthStateChanged(auth, (user) => {
  if (user) {
    signInButton.style.display = "none";
    userStatus.textContent =
      "Signed in as " + user.email;
  } else {
    signInButton.style.display = "inline-block";
    userStatus.textContent = "Not signed in";
  }
});

// -------------------------
// DAILY CHECKLIST
// -------------------------

const checklistItems = [
  "morningTeeth",
  "morningExercise",
  "morningPrayer",
  "morningJournal",
  "life20Minutes",
  "screensCar",
  "nightTeeth",
  "nightExercise",
  "nightPrayer",
  "nightJournal"
];

document.getElementById("checklistDate").textContent =
  today.toLocaleDateString("en-US", dateOptions);

// -------------------------
// UPDATE DAILY PROGRESS
// -------------------------

function updateDailyProgress() {
  let completed = 0;

  checklistItems.forEach((itemId) => {
    const checkbox = document.getElementById(itemId);

    if (checkbox.checked) {
      completed++;
    }
  });

  const total = checklistItems.length;
  const dailyPercent = (completed / total) * 100;

  document.getElementById("dailyProgressText").textContent =
    completed + " of " + total + " completed";

  document.getElementById("dailyPercentage").textContent =
    dailyPercent.toFixed(1) + "%";

  document.getElementById("dailyProgressBar").style.width =
    dailyPercent + "%";
}

updateDailyProgress();

// -------------------------
// FIRESTORE CHECKLIST DATE
// -------------------------

function getTodayKey() {
  const year = today.getFullYear();

  const month = String(today.getMonth() + 1)
    .padStart(2, "0");

  const day = String(today.getDate())
    .padStart(2, "0");

  return `${year}-${month}-${day}`;
}

const todayKey = getTodayKey();
let legacyScreen = null;
onAuthStateChanged(auth, user => {
  legacyScreen = null;
  document.getElementById("screensCar").checked = false;
  mountPanel(user, updateDailyProgress, () => legacyScreen === true);
  updateDailyProgress();
});

// Old cloud logs retain their original checkbox. New screen choices
// contribute only to the device's progress bar, never to saved scores.
function cloudScore() {
  const checklist = {};
  for (const id of checklistItems) {
    if (id !== "screensCar") checklist[id] = document.getElementById(id).checked;
  }
  const completed = Object.values(checklist).filter(Boolean).length + Number(legacyScreen === true);
  const total = Object.keys(checklist).length + Number(legacyScreen !== null);
  return {checklist, completed, total, percentage: completed / total * 100};
}

// -------------------------
// SAVE TODAY'S CHECKLIST
// -------------------------

async function saveTodayChecklist() {
  const user = auth.currentUser;

  if (!user) {
    return;
  }

  // Prevent an overnight-open tab from
  // saving today's changes to yesterday's date.
  if (getStreakTodayKey() !== todayKey) {
    window.location.reload();
    return;
  }

  const logReference = doc(
    db,
    "users",
    user.uid,
    "dailyLogs",
    todayKey
  );

  await setDoc(
    logReference,
    {
      date: todayKey,
      ...cloudScore(),
      updatedAt: serverTimestamp()
    },
    {
      merge: true
    }
  );
}

// -------------------------
// LOAD TODAY'S CHECKLIST
// -------------------------

async function loadTodayChecklist() {
  const user = auth.currentUser;

  if (!user) {
    return;
  }

  const logReference = doc(
    db,
    "users",
    user.uid,
    "dailyLogs",
    todayKey
  );

  const snapshot = await getDoc(logReference);

  if (auth.currentUser?.uid !== user.uid) return;
  if (snapshot.exists()) {
    const data = snapshot.data();
    if (typeof data.checklist?.screensCar === "boolean") legacyScreen = data.checklist.screensCar;

    if (data.checklist) {
      checklistItems.forEach((itemId) => {
        if (itemId === "screensCar") return;
        document.getElementById(itemId).checked =
          data.checklist[itemId] || false;
      });
    }
  } else {
    checklistItems.forEach((itemId) => {
      if (itemId === "screensCar") return;
      document.getElementById(itemId).checked = false;
    });
  }

  document.getElementById("screensCar").checked = localCheckbox(legacyScreen === true);
  updateDailyProgress();
}

// -------------------------
// SAVE WHEN CHECKBOX CHANGES
// -------------------------

checklistItems.forEach((itemId) => {
  if (itemId === "screensCar") return;
  const checkbox = document.getElementById(itemId);

  checkbox.addEventListener("change", async () => {
    updateDailyProgress();

    // Immediately update chart while saving.
    const previewId = previewConsistencyToday();

    try {
      await saveTodayChecklist();
      finishConsistencyPreview(previewId, true);
    } catch (error) {
      finishConsistencyPreview(previewId, false);
      console.error("Checklist save error:", error);
    }
  });
});

// -------------------------
// LOAD CHECKLIST AFTER LOGIN
// -------------------------

onAuthStateChanged(auth, async (user) => {
  if (user) {
    try {
      await loadTodayChecklist();
    } catch (error) {
      console.error("Checklist load error:", error);
    }
  }
});

updateDailyProgress();

// =================================================
// PORN-FREE STREAK TRACKER
// =================================================

const streakCount =
  document.getElementById("streakCount");

const streakStartDate =
  document.getElementById("streakStartDate");

const streakStatus =
  document.getElementById("streakStatus");

const resetStreakButton =
  document.getElementById("resetStreakButton");

let streakStartKey = null;
let streakUserId = null;
let unsubscribeStreak = null;
let creatingStreak = false;
let resettingStreak = false;

// -------------------------
// CURRENT LOCAL DATE
// -------------------------

function getStreakTodayKey() {
  const now = new Date();

  const year = now.getFullYear();

  const month = String(now.getMonth() + 1)
    .padStart(2, "0");

  const day = String(now.getDate())
    .padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// -------------------------
// CALCULATE STREAK DAYS
// -------------------------

function calculateStreakDays(
  startKey,
  endKey = getStreakTodayKey()
) {
  const [sy, sm, sd] =
    startKey.split("-").map(Number);

  const [ey, em, ed] =
    endKey.split("-").map(Number);

  const startUTC = Date.UTC(sy, sm - 1, sd);
  const endUTC = Date.UTC(ey, em - 1, ed);

  const difference = Math.round(
    (endUTC - startUTC) / 86400000
  );

  return Math.max(1, difference + 1);
}

// -------------------------
// UPDATE STREAK DISPLAY
// -------------------------

function updateStreakDisplay() {
  if (!streakStartKey) {
    streakCount.textContent = "—";
    streakStartDate.textContent = "Start Date: —";
    return;
  }

  const [year, month, day] =
    streakStartKey.split("-").map(Number);

  const displayDate =
    new Date(year, month - 1, day);

  const days = calculateStreakDays(streakStartKey);

  streakCount.textContent = "Day " + days;

  streakStartDate.textContent =
    "Start Date: " +
    displayDate.toLocaleDateString(
      "en-US",
      dateOptions
    );
}

// -------------------------
// LOAD AND SYNC STREAK
// -------------------------

onAuthStateChanged(auth, (user) => {
  if (unsubscribeStreak) {
    unsubscribeStreak();
    unsubscribeStreak = null;
  }

  streakUserId = user ? user.uid : null;
  streakStartKey = null;
  creatingStreak = false;

  updateStreakDisplay();
  resetStreakButton.disabled = true;

  if (!user) {
    streakStatus.textContent =
      "Sign in to view your streak.";
    return;
  }

  streakStatus.textContent = "Loading streak...";

  const streakRef = doc(
    db,
    "users",
    user.uid,
    "streak",
    "current"
  );

  unsubscribeStreak = onSnapshot(
    streakRef,

    async (snapshot) => {
      if (streakUserId !== user.uid) {
        return;
      }

      if (!snapshot.exists()) {
        if (creatingStreak) {
          return;
        }

        creatingStreak = true;

        streakStatus.textContent =
          "Starting your streak...";

        try {
          await runTransaction(
            db,
            async (transaction) => {
              const current =
                await transaction.get(streakRef);

              if (!current.exists()) {
                transaction.set(streakRef, {
                  startDate: getStreakTodayKey(),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp()
                });
              }
            }
          );
        } catch (error) {
          console.error(
            "Streak initialization error:",
            error
          );

          if (streakUserId === user.uid) {
            streakStatus.textContent =
              "Could not start streak. Check Firebase access.";
          }
        } finally {
          creatingStreak = false;
        }

        return;
      }

      const savedDate = snapshot.data().startDate;

      if (
        typeof savedDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(savedDate)
      ) {
        streakStatus.textContent =
          "Invalid streak start date.";
        resetStreakButton.disabled = true;
        return;
      }

      streakStartKey = savedDate;

      updateStreakDisplay();

      resetStreakButton.disabled = resettingStreak;

      if (!resettingStreak) {
        streakStatus.textContent =
          snapshot.metadata.fromCache
            ? "Showing cached streak data."
            : "Streak synchronized.";
      }
    },

    (error) => {
      console.error(
        "Streak synchronization error:",
        error
      );

      if (streakUserId === user.uid) {
        streakStatus.textContent =
          "Unable to synchronize streak.";

        resetStreakButton.disabled = true;
      }
    }
  );
});

// -------------------------
// RESET STREAK
// -------------------------

resetStreakButton.addEventListener(
  "click",
  async () => {
    const user = auth.currentUser;

    if (
      !user ||
      !streakStartKey ||
      resettingStreak
    ) {
      return;
    }

    const currentDays =
      calculateStreakDays(streakStartKey);

    const confirmed = window.confirm(
      `Reset your current streak (Day ${currentDays})?\n\n` +
      "Your previous streak will be saved to history.\n" +
      "A new streak will begin at Day 1."
    );

    if (!confirmed) {
      return;
    }

    resettingStreak = true;
    resetStreakButton.disabled = true;

    streakStatus.textContent =
      "Saving previous streak...";

    const streakRef = doc(
      db,
      "users",
      user.uid,
      "streak",
      "current"
    );

    const historyRef = doc(
      collection(
        db,
        "users",
        user.uid,
        "streakHistory"
      )
    );

    try {
      await runTransaction(
        db,
        async (transaction) => {
          const snapshot =
            await transaction.get(streakRef);

          if (!snapshot.exists()) {
            throw new Error(
              "No existing streak found."
            );
          }

          const previousStart =
            snapshot.data().startDate;

          if (
            typeof previousStart !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(previousStart)
          ) {
            throw new Error(
              "Invalid previous streak date."
            );
          }

          const resetDate = getStreakTodayKey();

          const daysReached =
            calculateStreakDays(
              previousStart,
              resetDate
            );

          // Preserve old streak in history.
          transaction.set(historyRef, {
            startDate: previousStart,
            endDate: resetDate,
            daysReached: daysReached,
            resetAt: serverTimestamp()
          });

          // Start a new streak.
          transaction.set(
            streakRef,
            {
              startDate: resetDate,
              updatedAt: serverTimestamp()
            },
            {
              merge: true
            }
          );
        }
      );

      if (streakUserId === user.uid) {
        streakStatus.textContent =
          "Streak reset. Previous streak saved!";
      }
    } catch (error) {
      console.error("Streak reset error:", error);

      if (streakUserId === user.uid) {
        streakStatus.textContent =
          "Reset failed. Previous streak preserved.";
      }
    } finally {
      resettingStreak = false;

      if (streakUserId === user.uid) {
        resetStreakButton.disabled = !streakStartKey;
      }
    }
  }
);

// Refresh streak day periodically.
setInterval(updateStreakDisplay, 60000);

// =================================================
// DAILY CONSISTENCY CHART
// =================================================

const consistencyCanvas =
  document.getElementById("consistencyChart");

const consistencyMonthLabel =
  document.getElementById("consistencyMonthLabel");

const consistencyStatus =
  document.getElementById("consistencyStatus");

const consistencyPrevMonth =
  document.getElementById("consistencyPrevMonth");

const consistencyNextMonth =
  document.getElementById("consistencyNextMonth");

// Start with current calendar month.
let consistencyMonth = new Date();
consistencyMonth.setDate(1);

let consistencyChart = null;
let consistencyUserId = null;
let consistencyUnsubscribe = null;
let consistencyRequestId = 0;
let consistencyLoaded = false;
let consistencyRecords = new Map();
let consistencyDateKeys = [];
let consistencyPreview = null;
let consistencyEditId = 0;

// -------------------------
// DATE HELPERS
// -------------------------

function consistencyDateKey(year, month, day) {
  return (
    `${year}-` +
    `${String(month + 1).padStart(2, "0")}-` +
    `${String(day).padStart(2, "0")}`
  );
}

function consistencyDateFromKey(key) {
  const [year, month, day] =
    key.split("-").map(Number);

  return new Date(year, month - 1, day);
}

// -------------------------
// MONTH NAVIGATION
// -------------------------

function updateConsistencyNavigation() {
  const now = new Date();

  const currentMonth = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  );

  consistencyMonthLabel.textContent =
    consistencyMonth.toLocaleDateString(
      "en-US",
      {
        month: "long",
        year: "numeric"
      }
    );

  consistencyPrevMonth.disabled =
    !consistencyUserId || !consistencyChart;

  consistencyNextMonth.disabled =
    !consistencyUserId ||
    !consistencyChart ||
    consistencyMonth >= currentMonth;
}

// -------------------------
// RENDER DAILY CONSISTENCY
// -------------------------

function renderConsistencyChart() {
  if (!consistencyChart) {
    return;
  }

  const labels = [];
  const percentages = [];

  consistencyDateKeys = [];

  if (consistencyLoaded) {
    const year = consistencyMonth.getFullYear();
    const month = consistencyMonth.getMonth();

    const daysInMonth =
      new Date(year, month + 1, 0).getDate();

    const currentDateKey = getStreakTodayKey();

    for (let day = 1; day <= daysInMonth; day++) {
      const key = consistencyDateKey(
        year,
        month,
        day
      );

      // Stop at today; do not display future dates.
      if (key > currentDateKey) {
        break;
      }

      // Missing past days count as 0%.
      // Invalid saved percentages remain gaps.
      let value = consistencyRecords.has(key)
        ? consistencyRecords.get(key)
        : 0;

      // Immediately preview today's changes.
      if (
        consistencyPreview &&
        consistencyPreview.userId === consistencyUserId &&
        consistencyPreview.key === key
      ) {
        value = consistencyPreview.percentage;
      }

      labels.push(`${month + 1}/${day}`);
      percentages.push(value);
      consistencyDateKeys.push(key);
    }
  }

  consistencyChart.data.labels = labels;
  consistencyChart.data.datasets[0].data =
    percentages;

  consistencyChart.update("none");
}

// -------------------------
// LOAD SELECTED MONTH
// -------------------------

function loadConsistencyMonth() {
  consistencyRequestId++;

  const requestId = consistencyRequestId;

  // Stop previous month listener.
  if (consistencyUnsubscribe) {
    consistencyUnsubscribe();
    consistencyUnsubscribe = null;
  }

  consistencyLoaded = false;
  consistencyRecords = new Map();

  updateConsistencyNavigation();
  renderConsistencyChart();

  if (!consistencyUserId) {
    consistencyStatus.textContent =
      "Sign in to view your consistency.";
    return;
  }

  if (!consistencyChart) {
    consistencyStatus.textContent =
      "Chart.js did not load. Check your connection and refresh.";
    return;
  }

  consistencyStatus.textContent =
    "Loading consistency data...";

  const year = consistencyMonth.getFullYear();
  const month = consistencyMonth.getMonth();

  const monthStart = consistencyDateKey(
    year,
    month,
    1
  );

  const nextMonthStart = new Date(
    year,
    month + 1,
    1
  );

  const monthEnd = consistencyDateKey(
    nextMonthStart.getFullYear(),
    nextMonthStart.getMonth(),
    1
  );

  // Read existing records by YYYY-MM-DD document ID.
  const monthQuery = query(
    collection(
      db,
      "users",
      consistencyUserId,
      "dailyLogs"
    ),
    orderBy(documentId()),
    startAt(monthStart),
    endBefore(monthEnd)
  );

  consistencyUnsubscribe = onSnapshot(
    monthQuery,

    (snapshot) => {
      if (requestId !== consistencyRequestId) {
        return;
      }

      const records = new Map();
      let invalidCount = 0;

      snapshot.forEach((dayDocument) => {
        const savedPercentage =
          dayDocument.data().percentage;

        // Use the ORIGINAL stored percentage.
        // Do not recalculate historical records.
        if (
          typeof savedPercentage === "number" &&
          Number.isFinite(savedPercentage) &&
          savedPercentage >= 0 &&
          savedPercentage <= 100
        ) {
          records.set(
            dayDocument.id,
            savedPercentage
          );
        } else {
          records.set(dayDocument.id, null);
          invalidCount++;
        }
      });

      consistencyRecords = records;
      consistencyLoaded = true;

      renderConsistencyChart();

      if (snapshot.metadata.fromCache) {
        consistencyStatus.textContent =
          "Showing cached data. Some records may not be up to date.";
      } else if (invalidCount > 0) {
        consistencyStatus.textContent =
          `${invalidCount} saved day(s) have invalid percentages and appear as gaps.`;
      } else if (snapshot.empty) {
        consistencyStatus.textContent =
          "No saved entries this month. Missing past days show 0%.";
      } else {
        consistencyStatus.textContent =
          "Up to date. Tap a point to see its percentage.";
      }
    },

    (error) => {
      if (requestId !== consistencyRequestId) {
        return;
      }

      console.error(
        "Consistency chart load error:",
        error
      );

      consistencyLoaded = false;
      renderConsistencyChart();

      consistencyStatus.textContent =
        "Could not load consistency data. Check your connection or Firebase access.";
    }
  );
}

// -------------------------
// PREVIEW TODAY'S CHECKLIST
// -------------------------

function previewConsistencyToday() {
  const user = auth.currentUser;

  if (
    !user ||
    getStreakTodayKey() !== todayKey
  ) {
    return null;
  }

  const editId = ++consistencyEditId;

  consistencyPreview = {
    editId: editId,
    userId: user.uid,
    key: getStreakTodayKey(),
    percentage: cloudScore().percentage
  };

  renderConsistencyChart();

  return editId;
}

// -------------------------
// FINISH CHECKLIST PREVIEW
// -------------------------

function finishConsistencyPreview(editId, saved) {
  if (
    editId === null ||
    consistencyPreview?.editId !== editId
  ) {
    return;
  }

  consistencyPreview = null;

  renderConsistencyChart();

  if (!saved) {
    consistencyStatus.textContent =
      "Today's change could not be saved. The chart shows stored data.";
  }
}

// -------------------------
// CREATE CHART.JS LINE CHART
// -------------------------

if (typeof window.Chart === "function") {
  consistencyChart = new window.Chart(
    consistencyCanvas,
    {
      type: "line",

      data: {
        labels: [],

        datasets: [
          {
            label: "Daily completion",
            data: [],

            borderColor: "#4caf50",
            backgroundColor: "#4caf50",

            borderWidth: 2.5,
            tension: 0.2,

            pointRadius: 3,
            pointHoverRadius: 6,
            pointHitRadius: 12,

            fill: false,
            spanGaps: false
          }
        ]
      },

      options: {
        responsive: true,
        maintainAspectRatio: false,

        interaction: {
          mode: "nearest",
          intersect: false
        },

        plugins: {
          legend: {
            display: false
          },

          tooltip: {
            callbacks: {
              title: (items) => {
                const key =
                  consistencyDateKeys[
                    items[0].dataIndex
                  ];

                return key
                  ? consistencyDateFromKey(
                      key
                    ).toLocaleDateString(
                      "en-US",
                      dateOptions
                    )
                  : "";
              },

              label: (context) => {
                const value =
                  context.parsed.y;

                const percentageText =
                  value.toLocaleString(
                    "en-US",
                    {
                      maximumFractionDigits: 2
                    }
                  );

                const isToday =
                  consistencyDateKeys[
                    context.dataIndex
                  ] === getStreakTodayKey();

                return (
                  `Completion: ${percentageText}%` +
                  (isToday ? " (in progress)" : "")
                );
              }
            }
          }
        },

        scales: {
          y: {
            min: 0,
            max: 100,

            ticks: {
              stepSize: 25,
              callback: (value) => `${value}%`
            }
          },

          x: {
            grid: {
              display: false
            },

            ticks: {
              autoSkip: true,
              maxTicksLimit: 9,
              maxRotation: 0
            }
          }
        }
      }
    }
  );
}

// -------------------------
// PREVIOUS MONTH BUTTON
// -------------------------

consistencyPrevMonth.addEventListener(
  "click",
  () => {
    consistencyMonth = new Date(
      consistencyMonth.getFullYear(),
      consistencyMonth.getMonth() - 1,
      1
    );

    loadConsistencyMonth();
  }
);

// -------------------------
// NEXT MONTH BUTTON
// -------------------------

consistencyNextMonth.addEventListener(
  "click",
  () => {
    const now = new Date();

    const next = new Date(
      consistencyMonth.getFullYear(),
      consistencyMonth.getMonth() + 1,
      1
    );

    const currentMonth = new Date(
      now.getFullYear(),
      now.getMonth(),
      1
    );

    // Do not navigate into future months.
    if (next > currentMonth) {
      return;
    }

    consistencyMonth = next;

    loadConsistencyMonth();
  }
);

// -------------------------
// LOAD CHART AFTER SIGN-IN
// -------------------------

onAuthStateChanged(auth, (user) => {
  consistencyUserId = user ? user.uid : null;

  consistencyPreview = null;

  loadConsistencyMonth();
});

// -------------------------
// HANDLE NEW CALENDAR DAY
// -------------------------

// The original checklist captures its date
// when the website first loads.
//
// If the page stays open overnight,
// refresh it so the new day gets its own
// Firebase document.

function reloadIfNewDay() {
  if (panelOpen()) return;
  if (getStreakTodayKey() !== todayKey) {
    window.location.reload();
  }
}

setInterval(reloadIfNewDay, 30000);

// Also check when returning to the browser tab.
document.addEventListener(
  "visibilitychange",
  () => {
    if (!document.hidden) {
      reloadIfNewDay();
    }
  }
);
