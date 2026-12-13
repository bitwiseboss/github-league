# GitHub League - Project Synopsis

## 1. Introduction
**GitHub League** is a gamified contribution-tracking platform designed to foster local and college-level developer communities. By integrating directly with GitHub, the platform automatically tracks open-source contributions (Pull Requests, Issues, and Code Reviews), assigns them scores based on customizable rules, and ranks developers on global and local community leaderboards. It transforms open-source participation into a healthy, competitive, and highly visible team activity.

## 2. Objective / Need
The core need for this platform stems from the desire to make open-source development more collaborative and localized. The primary objectives are to:
* **Bring people together:** Developers join a community specifically for their college or city.
* **Build local communities:** Each college or city gets its own dedicated group and its own leaderboard.
* **Encourage teamwork:** Members can easily see each other's work and motivate one another.
* **Support beginners:** New contributors can learn from active, experienced members nearby.
* **Motivate with healthy competition:** Points and rankings reward tangible, real-world contributions.
* **Count only real work:** Contributions made to your own personal repositories are ignored, ensuring the ranking stays fair and prevents gaming the system.
* **Show your work:** Every developer receives a public profile they can share to showcase their open-source journey.
* **Keep it easy:** Frictionless sign-in with GitHub OAuth ensures contributions are imported and synced automatically without manual data entry.

## 3. Modules
The system is divided into several distinct modules to handle its features:
* **Authentication & Onboarding Module:** Handles secure GitHub OAuth logins, session management, and routing users to join a specific college/city community upon their first login.
* **Sync Engine Module:** A background job system that communicates with the GitHub API to fetch user activities, filter out self-repository commits, and log the sync status (Pending, Success, Failed).
* **Scoring Engine Module:** Evaluates incoming contributions against a set of rules (e.g., assigning different points for a Merged PR vs. an Open Issue) and automatically updates the user's total score.
* **Leaderboard & Community Module:** Aggregates user scores to rank individuals globally and within their specific communities. Also calculates community-wide statistics.
* **Admin Module:** A restricted dashboard for administrators to manage communities, adjust scoring rules, moderate users, and view overall system health.

## 4. Database
The project uses a relational database (SQLite managed via Prisma ORM) with the following core entities:
* **User:** Stores GitHub metadata (username, avatar), total score, visibility preferences, and links the user to a `Community`.
* **Community:** Represents the college/city groups, storing the name, description, and total member count.
* **Contribution:** Records individual pieces of work (PRs, Issues, Reviews), linking them to the user and a specific `Repository`. It stores the assigned points, status (e.g., MERGED, OPEN), and sync timestamps.
* **Repository:** Keeps track of the external repositories where contributions are made to help filter out self-owned repositories.
* **ScoringRule:** Defines the dynamic points system (e.g., `PULL_REQUEST` + `MERGED` = 10 points).
* **SyncLog & Notification:** Tracks the success/failure of background GitHub API syncs and alerts users of important events.

## 5. Report
The platform features robust reporting and analytics mechanisms:
* **Public Leaderboards:** Real-time generation of ranked lists that can be filtered by specific communities.
* **Developer Profiles (Trend Reports):** Generates time-series data (visualized via trend graphs) showing a developer's contribution growth and score accumulation over weeks/months.
* **Admin System Reports:** The admin dashboard generates high-level aggregations reporting on Total Developers, Total Contributions, Active Communities, and API Sync Health, giving admins a bird's-eye view of platform engagement.

## 6. Interface
The frontend is a modern, responsive Single Page Application (SPA) built with React, Vite, and styled with Tailwind CSS:
* **Public Views:** A sleek landing page outlining the platform's value, alongside public leaderboards and public developer profiles.
* **Member Dashboard:** A private area where logged-in developers can view their recent synced contributions, current rank, point breakdown, and personal notifications.
* **Admin Shell:** A protected layout with navigation for managing `Users`, `Communities`, `Scoring`, and viewing `Reports`.
* **Data Visualization:** Uses components like `recharts` to render engaging charts of contribution trends and progress seamlessly inside user profiles.
