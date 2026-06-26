# Sage Focus: AI-Powered Pomodoro Study Companion

Sage Focus is an intelligent, offline study timer designed to solve the biggest flaw of the traditional Pomodoro Technique: passive timing. Instead of a standard timer that runs regardless of what you are doing, Sage Focus uses real-time face and gaze tracking in the browser to ensure you are actually studying. 

If you look away or look down at a phone for more than 2 seconds, the timer pauses. It resumes only when you return your focus to the screen.

---

## 🚀 Key Features

*   **Automated Accountability**: Zero manual interaction required to pause and resume.
*   **Social Media Blocker**: Temporarily blocks access to social media sites (`youtube.com`, `facebook.com`, `instagram.com`, etc.) during active study sessions by managing the system's `hosts` file and flushing DNS.
*   **Distraction Tolerance**: A 2-second buffer (temporal hysteresis) allows for natural shifting and blinking without triggering false alarms.
*   **Session Reset**: Gamifies deep focus—if you get distracted 5 times, the 25-minute session is automatically reset to 25:00.
*   **Complete Offline Privacy**: All AI inference is run locally in the browser via WebGL. No camera feed or tracking data ever leaves your device.
*   **Premium Web UI**: Responsive dark-mode glassmorphic theme with real-time gaze calibration meters and state indicators.

---

## 🛠️ How It Works (AI & Math)

Sage Focus loads the **MediaPipe FaceMesh** model to track 468 3D facial landmarks. It computes normalized, hardware-independent head pose ratios every 100ms:

```mermaid
graph TD
    Start([Start Session]) --> Web[Webcam Captures Frame]
    Web --> FaceDetect{Face Detected?}
    
    FaceDetect -- No --> DistState[Mark Distracted]
    FaceDetect -- Yes --> Calc[Calculate Yaw & Pitch Ratios]
    
    Calc --> ValYaw{Yaw |Ratio| > 0.12 or Pitch > 0.62?}
    ValYaw -- Yes --> DistState
    ValYaw -- No --> FocusState[Mark Focused]
    
    DistState --> GraceCheck{Distracted > 2s?}
    GraceCheck -- No --> TickGrace[Timer Continues / Border Flashes Orange]
    GraceCheck -- Yes --> PauseTimer[Pause Timer & Increment Distraction Count]
    
    PauseTimer --> CountCheck{Distractions >= 5?}
    CountCheck -- Yes --> ResetSession[Reset Timer to 25:00 & Alert User]
    CountCheck -- No --> BlockerActive[Blocker Active - Social Media Blocked]
    
    FocusState --> ResetGrace[Reset Grace Timer]
    ResetGrace --> DecTimer[Decrement Focus Timer 1s]
    DecTimer --> BlockerActive
    
    BlockerActive --> NextFrame[Process Next Frame]
    NextFrame --> Web
    
    ResetSession --> EndSession([Session Ended])
```

1.  **Yaw Ratio (Horizontal Orientation)**:
    Checks if you are looking to the left or right of the screen.
    $$YawRatio = \frac{x_{nose} - x_{left}}{x_{right} - x_{left}} - 0.5$$
    *Where $x_{left} < x_{right}$ are the horizontal extremities of your face (landmarks `234` and `454`), and $x_{nose}$ is the nose tip (landmark `1`).*
    *   **Distraction Threshold**: $|YawRatio| > 0.12$

2.  **Pitch Ratio (Vertical Orientation)**:
    Checks if you are tilting your head down (e.g. looking at a smartphone).
    $$PitchRatio = \frac{y_{nose} - y_{forehead}}{y_{chin} - y_{forehead}}$$
    *Where $y_{forehead}$ is landmark `10` and $y_{chin}$ is landmark `152`.*
    *   **Distraction Threshold**: $PitchRatio > 0.62$

3.  **Presence Detection**:
    If your face is not detected in the camera frame, you are immediately marked as distracted.

---

## 🖥️ Installation & Running

Sage Focus requires **zero third-party language installations (no Node.js or Python required)**. It runs on a lightweight PowerShell backend.

1.  Clone the repository or download the source code files.
2.  Open the directory and double-click **`run_server.bat`**.
3.  Accept the Windows User Account Control (UAC) prompt (required to run the server and edit the hosts file to block social media).
4.  The application will start on `http://localhost:8080` and open in your default browser.
5.  Allow camera access in your browser, look at the screen, and click **Start Session**.

---

## ⚖️ National Policy Alignment
Sage Focus aligns with India’s **NEP 2020** and **Samagra Shiksha** digital initiatives by providing a low-cost, offline-first, ICT-enabled self-regulated learning tool that students can run on any consumer-grade computer with a web camera.
