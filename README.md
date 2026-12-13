🏆 GitHub League

Track Contributions. Compete with Developers. Grow Together.

GitHub League is a full-stack developer community platform designed to make open-source contributions and developer growth more engaging. It connects with GitHub to track developer activity, calculate contribution scores, display leaderboards, and encourage collaboration through communities.

The platform transforms GitHub contributions into a competitive and community-driven experience, helping developers stay consistent, showcase their progress, and connect with like-minded programmers.

🌐 Live Demo: https://github-league-delta.vercel.app/

💻 GitHub Repository: https://github.com/bitwiseboss/github-league

---

✨ Features

1. GitHub Authentication

- Secure login using GitHub OAuth.
- Connects users with their GitHub accounts.
- Personalized developer profiles.

2. Contribution Tracking

- Synchronizes GitHub activity.
- Tracks pull requests, issues, and code reviews.
- Calculates contribution points using scoring rules.
- Displays developer activity and progress.

3. Leaderboard & Rankings

- Ranks developers based on their contributions.
- Displays weekly points and overall performance.
- Encourages healthy competition among developers.

4. Developer Communities

- Join communities based on interests.
- Discover and connect with other developers.
- Participate in a collaborative developer environment.

5. Developer Dashboard

- View contribution statistics.
- Monitor progress through activity heatmaps.
- Explore contribution trends and rankings.

6. Admin Dashboard

- Manage platform communities.
- Configure contribution scoring rules.
- Access administrative platform features.

---

🛠️ Tech Stack

Technology| Purpose
React| Frontend UI
Vite| Frontend development and build tool
TypeScript| Type-safe development
Node.js| Backend runtime
PostgreSQL| Database
Neon| Cloud-hosted PostgreSQL
Prisma ORM| Database management
GitHub OAuth| User authentication
Vercel| Deployment and hosting

---

🏗️ Project Architecture

GitHub League follows a full-stack architecture:

- Frontend: React, Vite, and TypeScript handle the user interface and interactions.
- Backend: Node.js API handles authentication, business logic, and GitHub synchronization.
- Database: PostgreSQL stores user profiles, communities, contribution records, and platform data.
- ORM: Prisma manages database models and queries.
- Authentication: GitHub OAuth enables users to sign in using their GitHub accounts.
- Deployment: Vercel hosts the application and API.

---

🚀 Getting Started

Follow these steps to run the project locally.

Prerequisites

Make sure you have installed:

- Node.js
- npm
- Git
- A GitHub account

1. Clone the repository

git clone https://github.com/bitwiseboss/github-league.git

2. Navigate to the project directory

cd github-league

3. Install dependencies⁹

npm install

4. Configure environment variables

Create a ".env" file in the project root and configure the required environment variables.

These may include:

- PostgreSQL database connection URL
- GitHub OAuth Client ID
- GitHub OAuth Client Secret
- Session or authentication secret

Use the variable names expected by the application code. Never commit your actual credentials or ".env" file.

5. Generate Prisma Client

npx prisma generate

6. Run the development server

npm run dev

The application should now be available at the local URL displayed in your terminal.

---

🎯 Project Goal

The goal of GitHub League is to create an environment where developers can make consistent progress, contribute to open-source projects, track their achievements, and learn from one another.

Instead of treating GitHub contributions as just activity statistics, GitHub League turns them into a shared experience built around growth, collaboration, and friendly competition.

---

🔮 Future Improvements

- Open-source issue discovery and recommendations.
- AI-powered developer profile insights.
- College-level coding leagues and competitions.
- Developer team matching.
- Portfolio generation base on github activity.
- Internship and career opportunity discovery.
- Advanced analytics and contribution insights.
  
👨‍💻 Author

BitwiseBoss

GitHub: https://github.com/bitwiseboss

⭐ If you find GitHub League interesting, consider giving the repository a star!
Built to make developer growth more collaborative, competitive, and consistent.
