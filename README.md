# AI-Based Smart EV Charging Station

A prototype smart Electric Vehicle (EV) charging station built for the 7th-semester Electronics and Computer Engineering minor project. It combines software-based user authentication on the dashboard, real-time power monitoring, WebSocket telemetry, tunneling via ngrok, dashboard hosting on Netlify, and AI-assisted load management and session analytics.

## Key Features
- **Software-Based User Authentication:** Handles user login and session control directly through the web dashboard without physical RFID hardware.
- **Real-Time Power Monitoring:** Tracks electrical parameters and charging status during active sessions.
- **WebSocket Communication:** Streams live telemetry and session updates to the connected dashboard/backend.
- **Tunneling & Cloud Deployment:** Uses ngrok to expose local services and Netlify to host/deploy the web dashboard.
- **AI-Driven Load Management & Analytics:** Analyzes usage patterns and power demand to support smarter load balancing and session tracking.

## Hardware & Software Stack
- **Controller:** Arduino Uno
- **Authentication:** Software dashboard authentication (no physical RFID hardware)
- **Communication & Networking:** WebSocket protocol, ngrok tunneling
- **Dashboard Deployment:** Netlify
- **Analytics / AI:** Load management and session analytics module
- **Tools:** Arduino IDE

