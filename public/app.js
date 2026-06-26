// Sage Focus - AI Gaze Tracking Pomodoro Companion
// Frontend Controller

// Configuration Constants
const TIMER_DEFAULT = 25 * 60; // 25 minutes in seconds
const GRACE_PERIOD_MS = 2000; // 2 seconds distraction tolerance
const MAX_DISTRACTIONS = 5;
const UPDATE_INTERVAL_MS = 100; // FaceMesh process throttle / check interval

// App State
let timerDuration = TIMER_DEFAULT;
let timeLeft = timerDuration;
let timerInterval = null;
let isTimerRunning = false;
let distractionCount = 0;
let totalFocusTime = 0; // accumulated focus seconds
let lastTickTime = null; // tracking actual elapsed time

// Gaze Tracking State
let distractedStartTime = null;
let isCurrentlyDistracted = false;
let hasCameraPermission = false;
let isServerOnline = false;

// MediaPipe Elements
let faceMesh = null;
let cameraHelper = null;

// DOM Elements
const webcam = document.getElementById('webcam');
const canvas = document.getElementById('overlay-canvas');
const canvasCtx = canvas.getContext('2d');
const calibrationOverlay = document.getElementById('calibration-overlay');

const trackerStateBadge = document.getElementById('tracker-state');
const serverStatusBadge = document.getElementById('server-status');
const blockerToggle = document.getElementById('blocker-toggle');
const blockerWarning = document.getElementById('blocker-warning');
const blockerDesc = document.getElementById('blocker-desc');

const timerDigits = document.getElementById('timer-digits');
const progressRingBar = document.getElementById('progress-ring-bar');
const sessionPhaseLabel = document.getElementById('session-phase-label');

const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnReset = document.getElementById('btn-reset');

const statLookaways = document.getElementById('stat-lookaways');
const statFocusTime = document.getElementById('stat-focus-time');

const yawBar = document.getElementById('yaw-bar');
const yawVal = document.getElementById('yaw-val');
const pitchBar = document.getElementById('pitch-bar');
const pitchVal = document.getElementById('pitch-val');

// SVG Ring Circumference: 2 * PI * r = 2 * PI * 96 = 603.18
const RING_CIRCUMFERENCE = 603.18;

// Initial Setup
function init() {
    setupEventListeners();
    checkServerStatus();
    updateTimerDisplay();
    
    // Set Canvas dimensions to match styling aspect ratio
    canvas.width = 640;
    canvas.height = 480;

    // Reset status on load
    setAppColorState('idle');
}

// 1. Check if the local PowerShell server is online (for website blocking)
async function checkServerStatus() {
    try {
        const response = await fetch('/api/status', { method: 'GET', timeout: 3000 });
        if (response.ok) {
            const data = await response.json();
            if (data.admin) {
                isServerOnline = true;
                serverStatusBadge.className = 'status-badge status-online';
                serverStatusBadge.querySelector('.status-label').innerHTML = '<i class="fa-solid fa-server"></i> Blocker: Active (Admin)';
                blockerToggle.disabled = false;
                blockerToggle.checked = true; // enable by default if server is online
                blockerWarning.style.display = 'none';
                blockerDesc.textContent = 'Social media websites will be blocked during focus sessions.';
                return;
            }
        }
    } catch (e) {
        // Fail silently and keep offline state
    }
    
    // Server is offline (static html file execution)
    isServerOnline = false;
    serverStatusBadge.className = 'status-badge status-offline';
    serverStatusBadge.querySelector('.status-label').innerHTML = '<i class="fa-solid fa-server"></i> Blocker: Offline';
    blockerToggle.disabled = true;
    blockerToggle.checked = false;
    blockerWarning.style.display = 'flex';
    blockerDesc.textContent = 'Run run_server.bat as Administrator to enable.';
}

// 2. State-based UI color customization
function setAppColorState(state) {
    // Remove all classes first
    document.body.classList.remove('state-focused', 'state-paused', 'state-reset');
    trackerStateBadge.className = 'state-indicator';

    if (state === 'focused') {
        document.body.classList.add('state-focused');
        trackerStateBadge.textContent = 'Focused';
        trackerStateBadge.classList.add('state-focused-badge');
        sessionPhaseLabel.textContent = 'FOCUS ACTIVE';
    } else if (state === 'paused') {
        document.body.classList.add('state-paused');
        trackerStateBadge.textContent = 'Paused';
        trackerStateBadge.classList.add('state-paused-badge');
        sessionPhaseLabel.textContent = 'DISTRACTED - PAUSED';
    } else if (state === 'reset') {
        document.body.classList.add('state-reset');
        trackerStateBadge.textContent = 'Reset';
        trackerStateBadge.classList.add('state-reset-badge');
        sessionPhaseLabel.textContent = 'SESSION RESET';
    } else {
        // Idle
        trackerStateBadge.textContent = 'Idle';
        trackerStateBadge.classList.add('state-idle');
        sessionPhaseLabel.textContent = 'FOCUS SESSION';
    }
}

// 3. Event Listeners Setup
function setupEventListeners() {
    btnStart.addEventListener('click', startSession);
    btnPause.addEventListener('click', () => pauseSession(true)); // manual pause
    btnReset.addEventListener('click', resetSession);
    
    // Safe unblocking when browser tab is closed/navigated away
    window.addEventListener('beforeunload', () => {
        if (isTimerRunning && isServerOnline && blockerToggle.checked) {
            navigator.sendBeacon('/api/unblock');
        }
    });
}

// 4. Timer Functions
function updateTimerDisplay() {
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    timerDigits.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

    // Update circular progress ring
    const percent = timeLeft / timerDuration;
    const offset = RING_CIRCUMFERENCE - (percent * RING_CIRCUMFERENCE);
    progressRingBar.style.strokeDashoffset = offset;
}

async function startSession() {
    if (isTimerRunning) return;

    calibrationOverlay.classList.remove('active');
    calibrationOverlay.innerHTML = `
        <i class="fa-solid fa-spinner fa-spin fa-2x"></i>
        <p>Loading AI Face Mesh models and starting camera...</p>
    `;
    calibrationOverlay.classList.add('active');

    try {
        if (!faceMesh) {
            await initializeFaceMesh();
        }

        if (!cameraHelper) {
            await startCamera();
        }

        calibrationOverlay.classList.remove('active');
        isTimerRunning = true;
        btnStart.disabled = true;
        btnPause.disabled = false;
        lastTickTime = Date.now();

        // Start timer engine interval
        timerInterval = setInterval(tick, 1000);
        setAppColorState('focused');

        // Trigger local block request
        if (isServerOnline && blockerToggle.checked) {
            await fetch('/api/block', { method: 'POST' });
        }
    } catch (error) {
        console.error('Initialization error:', error);
        calibrationOverlay.innerHTML = `
            <i class="fa-solid fa-triangle-exclamation fa-2x" style="color:var(--reset-color)"></i>
            <p>Could not initialize camera or AI library. Please verify camera permissions in your browser.</p>
        `;
        calibrationOverlay.classList.add('active');
    }
}

async function pauseSession(isManual = false) {
    if (!isTimerRunning) return;

    isTimerRunning = false;
    clearInterval(timerInterval);
    timerInterval = null;

    btnStart.disabled = false;
    btnPause.disabled = true;

    setAppColorState('paused');

    // Trigger local unblock request
    if (isServerOnline && blockerToggle.checked) {
        await fetch('/api/unblock', { method: 'POST' });
    }

    if (isManual) {
        trackerStateBadge.textContent = 'Manual Pause';
        sessionPhaseLabel.textContent = 'SESSION PAUSED';
    }
}

async function resetSession() {
    // Clear interval
    clearInterval(timerInterval);
    timerInterval = null;

    isTimerRunning = false;
    timeLeft = timerDuration;
    distractionCount = 0;
    totalFocusTime = 0;
    distractedStartTime = null;
    isCurrentlyDistracted = false;

    // Reset UI
    updateTimerDisplay();
    statLookaways.textContent = `0 / ${MAX_DISTRACTIONS}`;
    statFocusTime.textContent = '0m 0s';
    
    yawBar.style.width = '0%';
    yawVal.textContent = '0.00';
    pitchBar.style.height = '0%';
    pitchVal.textContent = '0.00';

    btnStart.disabled = false;
    btnPause.disabled = true;

    setAppColorState('idle');

    // Remove any active block on reset
    if (isServerOnline && blockerToggle.checked) {
        await fetch('/api/unblock', { method: 'POST' });
    }
}

function handleSessionComplete() {
    pauseSession(true);
    timeLeft = timerDuration;
    updateTimerDisplay();
    
    // Celebration effect or alert
    alert("🎉 Congratulations! You have successfully completed your 25-minute Sage Focus session!");
    resetSession();
}

function tick() {
    if (!isTimerRunning || isCurrentlyDistracted) return;

    const now = Date.now();
    const elapsed = Math.round((now - lastTickTime) / 1000);
    lastTickTime = now;

    if (elapsed > 0) {
        timeLeft -= elapsed;
        totalFocusTime += elapsed;
        
        // Update stats
        const minutes = Math.floor(totalFocusTime / 60);
        const seconds = totalFocusTime % 60;
        statFocusTime.textContent = `${minutes}m ${seconds}s`;

        if (timeLeft <= 0) {
            timeLeft = 0;
            updateTimerDisplay();
            handleSessionComplete();
        } else {
            updateTimerDisplay();
        }
    }
}

// 5. MediaPipe FaceMesh Initialization
function initializeFaceMesh() {
    return new Promise((resolve, reject) => {
        try {
            faceMesh = new FaceMesh({
                locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
            });

            faceMesh.setOptions({
                maxNumFaces: 1,
                refineLandmarks: false, // disable ocular refinement to speed up CPU inference
                minDetectionConfidence: 0.5,
                minTrackingConfidence: 0.5
            });

            faceMesh.onResults(onResults);
            resolve();
        } catch (e) {
            reject(e);
        }
    });
}

function startCamera() {
    return new Promise((resolve, reject) => {
        cameraHelper = new Camera(webcam, {
            onFrame: async () => {
                // Only send frames if session is active
                if (isTimerRunning) {
                    await faceMesh.send({ image: webcam });
                }
            },
            width: 640,
            height: 480
        });

        cameraHelper.start()
            .then(() => {
                hasCameraPermission = true;
                resolve();
            })
            .catch((err) => {
                reject(err);
            });
    });
}

// 6. Attention / Pose Gaze Algorithms
function onResults(results) {
    // Check if the canvas context is ready
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw mirrored camera feed onto canvas
    canvasCtx.translate(canvas.width, 0);
    canvasCtx.scale(-1, 1);
    canvasCtx.drawImage(results.image, 0, 0, canvas.width, canvas.height);
    canvasCtx.restore();

    let faceDetected = false;
    let isDistracted = false;

    if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
        faceDetected = true;
        const landmarks = results.multiFaceLandmarks[0];

        // Highlight tracking points on canvas (draw on restored canvas coordinate space)
        // Draw face structural wireframe (tesselation)
        drawConnectors(canvasCtx, landmarks, FACEMESH_TESSELATION, {color: 'rgba(255, 255, 255, 0.1)', lineWidth: 0.5});

        // Key Landmarks
        const nose = landmarks[1];
        const forehead = landmarks[10];
        const chin = landmarks[152];
        const leftEx = landmarks[234];
        const rightEx = landmarks[454];

        if (nose && forehead && chin && leftEx && rightEx) {
            // Sort horizontal extremities to ensure left coordinate is smaller
            const x_left = Math.min(leftEx.x, rightEx.x);
            const x_right = Math.max(leftEx.x, rightEx.x);
            const x_nose = nose.x;

            const y_forehead = forehead.y;
            const y_chin = chin.y;
            const y_nose = nose.y;

            // 1. Yaw Ratio (Horizontal deviation)
            // Range of nose relative to face bounds: [0, 1]
            // Centered face should yield ~0.5. Subtract 0.5 to offset around 0.
            const yawRatio = ((x_nose - x_left) / (x_right - x_left)) - 0.5;
            
            // 2. Pitch Ratio (Vertical deviation)
            // Normalized position of nose relative to forehead & chin
            const pitchRatio = (y_nose - y_forehead) / (y_chin - y_forehead);

            // Update UI Gaze Meters
            // Yaw value: map -0.5 to 0.5 onto UI bar
            const yawPercent = Math.min(Math.max((yawRatio + 0.5) * 100, 0), 100);
            yawBar.style.left = Math.min(yawPercent, 50) + '%';
            yawBar.style.width = Math.abs(yawPercent - 50) + '%';
            yawVal.textContent = yawRatio.toFixed(2);

            // Pitch value: map 0 to 1 onto UI bar
            const pitchPercent = Math.min(Math.max(pitchRatio * 100, 0), 100);
            pitchBar.style.height = pitchPercent + '%';
            pitchVal.textContent = pitchRatio.toFixed(2);

            // Check distraction thresholds
            const yawThresholdExceeded = Math.abs(yawRatio) > 0.12;
            const pitchThresholdExceeded = pitchRatio > 0.62;

            // Colors for metrics bars
            yawBar.style.backgroundColor = yawThresholdExceeded ? 'var(--pause-color)' : 'var(--focus-color)';
            pitchBar.style.backgroundColor = pitchThresholdExceeded ? 'var(--pause-color)' : 'var(--focus-color)';

            if (yawThresholdExceeded || pitchThresholdExceeded) {
                isDistracted = true;
            }

            // Draw tracking indicator circles on the canvas overlay
            // (1 - x) is used to map coordinates to mirrored canvas output
            const keyPoints = [
                { lm: nose, color: '#34d399', size: 6 },       // Nose Tip
                { lm: forehead, color: '#38bdf8', size: 4 },   // Forehead
                { lm: chin, color: '#38bdf8', size: 4 },       // Chin
                { lm: leftEx, color: '#f43f5e', size: 4 },     // Left Edge
                { lm: rightEx, color: '#f43f5e', size: 4 }     // Right Edge
            ];

            keyPoints.forEach(pt => {
                const cx = (1 - pt.lm.x) * canvas.width;
                const cy = pt.lm.y * canvas.height;
                canvasCtx.beginPath();
                canvasCtx.arc(cx, cy, pt.size, 0, 2 * Math.PI);
                canvasCtx.fillStyle = pt.color;
                canvasCtx.fill();
            });
        }
    } else {
        // Face is completely missing from camera
        isDistracted = true;
        
        // Reset meters to idle/zero
        yawBar.style.width = '0%';
        yawVal.textContent = 'N/A';
        pitchBar.style.height = '0%';
        pitchVal.textContent = 'N/A';
    }

    // 7. Distraction Hysteresis Engine
    if (isDistracted) {
        if (distractedStartTime === null) {
            // Distraction starts
            distractedStartTime = Date.now();
        } else {
            const timeDistracted = Date.now() - distractedStartTime;
            
            // Check if 2-second grace period exceeded
            if (timeDistracted > GRACE_PERIOD_MS) {
                if (!isCurrentlyDistracted) {
                    isCurrentlyDistracted = true;
                    distractionCount++;
                    statLookaways.textContent = `${distractionCount} / ${MAX_DISTRACTIONS}`;

                    if (distractionCount >= MAX_DISTRACTIONS) {
                        // Max distractions met -> Reset session to 25:00
                        setAppColorState('reset');
                        setTimeout(() => {
                            resetSession();
                            alert("⚠️ Session Reset! You looked away 5 times. Stay focused next time!");
                        }, 500);
                    } else {
                        // Auto pause
                        setAppColorState('paused');
                    }
                }
            } else {
                // Within 2s grace period: flash orange alert border but don't pause yet
                if (!isCurrentlyDistracted) {
                    sessionPhaseLabel.textContent = `REFOCUS WINDOW: ${((GRACE_PERIOD_MS - timeDistracted)/1000).toFixed(1)}s`;
                    document.body.classList.add('state-paused');
                }
            }
        }
    } else {
        // Focused!
        distractedStartTime = null;
        if (isCurrentlyDistracted) {
            // Was distracted, returned focus
            isCurrentlyDistracted = false;
            setAppColorState('focused');
            lastTickTime = Date.now(); // reset tick tracking time to avoid jump
        } else {
            // Keep focused color state if running
            if (isTimerRunning) {
                setAppColorState('focused');
            }
        }
    }
}

// Start app
window.addEventListener('DOMContentLoaded', init);
