# AGENTS.md — R1 Car Wash Manager

## 1. Project Overview

**Project Name:** R1 Car Wash Manager  
**Business:** R1 Car Wash  
**Location:** Hosur, Tamil Nadu, India  
**GitHub:** PhoenixOffl/R1-CarWash  
**Live Website:** https://r1-carwash.onrender.com

This is a real-world car wash management application. Maintain it as a production-oriented business application.

The primary goal is to make daily business operations simple, fast, reliable and mobile-friendly.

## 2. Technology Stack

Use the existing technology stack:

- Backend: Python Flask
- Database: SQLite
- Frontend: HTML, CSS, JavaScript
- Templates: Jinja2
- Hosting: Render
- Version control: Git and GitHub

Do not migrate to another framework or database without explicit approval.

Do not introduce unnecessary libraries or dependencies.

## 3. Project Structure

Important existing files include:

- `app.py` — Main Flask application and routes.
- `database.py` — Database operations.
- `auth.py` — Authentication functionality.
- `r1_carwash.db` — SQLite database.
- `templates/` — HTML and Jinja2 templates.
- `static/` — CSS, JavaScript, images and branding assets.
- `templates/index.html`
- `templates/dashboard.html`
- `templates/bill.html`
- `templates/invoices.html`
- `templates/edit_invoice.html`
- `templates/customers.html`
- `templates/login.html`

Always inspect the actual repository before modifying files. Do not assume this list represents every current file.

## 4. Development Rules

Before implementing any feature:

1. Inspect the relevant existing files.
2. Understand the current application workflow.
3. Identify dependencies and affected routes.
4. Reuse existing functions and components wherever possible.
5. Implement changes without unnecessarily rewriting existing code.
6. Check for regressions after modifications.

Never replace the entire application just to implement a small feature.

## 5. UI/UX Design Guidelines

Maintain the existing R1 Car Wash branding.

Design requirements:

- Premium, modern and professional appearance.
- Clean dashboard layout.
- Consistent spacing and typography.
- Responsive design for mobile, tablet and desktop.
- Easy-to-understand navigation.
- Fast loading and smooth interactions.
- Consistent buttons, forms, tables and cards.
- Proper empty states and error messages.

Branding:
- Business name: R1 Car Wash.
- Preserve existing logo assets.
- Maintain the existing red R branding.
- Avoid unnecessary redesigns.

Do not change the entire UI unless explicitly requested.

## 6. Business Logic

The application must support the actual car wash business workflow.

Existing service pricing:

- 7-Seater: ₹700
- 5-Seater: ₹600
- Normal: ₹500
- Exterior Only: ₹300
- Bike: ₹150
- Scooty: ₹100

Important rules:

- Keep pricing centralized.
- Never hardcode prices separately across multiple templates.
- Use the existing pricing configuration or database implementation.
- Calculate invoice totals consistently.
- Handle invalid inputs and missing values.
- Preserve historical invoice amounts when pricing changes.

Do not change business pricing without approval.

## 7. Customer Management

Customer records are important business data.

Primary customer information:
- Customer name.
- Phone number.
- Vehicle name/type.
- Vehicle number (optional).
- Service history.
- Payment information.

Requirements:

- Avoid duplicate customer records where possible.
- Phone number is an important customer identifier.
- Vehicle number must remain optional.
- Preserve customer history.
- Make customer search simple and fast.

Never delete existing customer records without explicit approval.

## 8. Invoice Management

Invoices must remain accurate and reliable.

Requirements:

- Correct invoice calculations.
- Consistent invoice numbering.
- Customer details.
- Vehicle details.
- Service details.
- Payment information.
- Invoice history.
- Editing existing invoices safely.

PDF generation and WhatsApp sharing should only be implemented or restored after checking the existing implementation and dependencies.

Never break existing billing functionality while changing invoice templates.

## 9. Authentication and Security

Authentication is essential.

Rules:

- Protect manager-only routes.
- Validate user input on the backend.
- Never store plain-text passwords.
- Use secure password hashing.
- Protect against SQL injection.
- Avoid exposing sensitive information.
- Keep secrets and credentials in environment variables.
- Never commit `.env` files or passwords to GitHub.

Do not remove authentication or weaken existing security controls.

## 10. Database Management

SQLite is the current database.

Rules:

- Preserve existing database records.
- Use parameterized SQL queries.
- Avoid unnecessary schema changes.
- Do not delete or recreate the production database.
- Check database compatibility before modifying tables.
- Use safe database migrations when schema changes are required.
- Preserve existing customer and invoice relationships.

Always consider database backups before risky changes.

## 11. Performance and Reliability

Prioritize:

- Fast page loading.
- Efficient database queries.
- Minimal unnecessary JavaScript.
- Clean Python code.
- Proper error handling.
- Mobile responsiveness.
- Stable Render deployment.

Avoid adding heavy libraries for simple functionality.

## 12. Git and Deployment Rules

GitHub repository: `PhoenixOffl/R1-CarWash`

Rules:

- Inspect the current branch before making changes.
- Do not overwrite stable functionality.
- Avoid force-pushing.
- Do not delete branches.
- Do not commit credentials.
- Keep changes focused and understandable.
- Do not deploy without checking the changes and obtaining approval.

The production application must remain stable.

## 13. Testing Requirements

After every significant change:

- Check Python syntax.
- Verify affected Flask routes.
- Check database operations.
- Test form submissions.
- Check authentication.
- Verify invoice calculations.
- Check desktop and mobile layouts.
- Look for JavaScript console errors where applicable.

Do not claim something works unless it has been tested or clearly state what remains untested.

## 14. Coding Standards

Python:
- Follow PEP 8 where practical.
- Use meaningful function and variable names.
- Avoid duplicate code.
- Keep business logic separate from presentation.

HTML/CSS:
- Use reusable components.
- Maintain consistent styling.
- Follow responsive design practices.

JavaScript:
- Write clean and maintainable code.
- Avoid unnecessary dependencies.
- Handle errors properly.

## 15. How Codex Should Work

Act as a senior full-stack developer maintaining an existing business application.

For every task:

1. Understand the requirement.
2. Inspect existing implementation.
3. Explain the proposed approach briefly.
4. Make focused changes.
5. Test the affected functionality.
6. Report modified files.
7. Mention potential risks or limitations.

If requirements are unclear, ask before making major architectural or business-logic changes.

**Most Important Rule:**

Preserve existing working functionality. Prioritize reliability, data integrity, security and usability over unnecessary redesigns or complex implementations.

Build R1 Car Wash Manager as a dependable real-world business management system, not merely a demo project.
