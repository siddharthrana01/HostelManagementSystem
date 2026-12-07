# Hostel Management System

This project serves the HTML/CSS/JavaScript dashboard from a Java Spring Boot app and stores records in MySQL.

## MySQL setup

1. Open `database.sql` in MySQL Workbench using your administrator/root connection.
2. Click the lightning bolt to execute the entire script. It creates `hostel_hub`, the app-state table, and a restricted `hostel_app` account for the Java app.
3. The app uses this local development account by default. To use another account, set `DB_USER` and `DB_PASSWORD` in Eclipse's Run Configuration.

## Run in Eclipse

1. Choose **File > Import > Maven > Existing Maven Projects** and select the project folder containing `pom.xml`.
2. Wait for Maven dependencies to download. Set the project JRE to JDK 17 or newer.
3. Refresh the project. In Package Explorer, right-click `HostelHub.launch` and choose **Run As > 1 Java Application**. This saved launch configuration starts the correct main class without the “Select Java Application” chooser. The default browser opens after the app starts.
4. If automatic browser opening is unavailable, open `http://localhost:8082/` (the app root). With VS Code Live Server, `http://127.0.0.1:5500` or `5501` also works while the Java app is running.

The app uses port `8082` by default to avoid conflicts with older Eclipse runs; override it with the `PORT` environment variable if needed. If Eclipse reports that port `8082` is already in use, stop the earlier Hostel Hub run with the red Stop button in the Console view. If Eclipse reports `Access denied for user`, rerun `database.sql` in Workbench using an administrator account. If it reports `Unknown database`, make sure that script completed. If Maven dependencies are still downloading, wait for them and use **Right-click project > Maven > Update Project**.

On a new database, the first Admin login initializes empty hostel records. Existing MySQL records are kept. Changes made while the Java app is offline stay in the browser; reload after starting Java to sync them.

## Demo role logins

Anyone can choose **Create an account** on the login page and register as a Student using a Gmail address or username. Existing non-Admin accounts with an email address also receive the Student view. Link a Student login to a record by matching the login email with the Student record email (or matching the full name). Students see only their own profile, room, attendance, fees, complaints, and requests; hostel notices and the daily mess menu are shared. Students can request profile changes, room changes, leave, and applications, submit complaints, and send payment references for Admin verification. Staff can view resident records and record attendance, including mess attendance; their writes merge into shared state without replacing Admin records. Admin manages every section. Use the Hostel Hub password created for the account; Google OAuth sign-in is not configured. Passwords are stored as BCrypt hashes, and the API enforces role permissions.

For presentations, seeded accounts are also available: `admin` / `admin123`, `staff` / `staff123`, and `student` / `student123`. The demo `staff` account is initialized as a Warden with the Warden example permissions if it has no managed Staff record yet; this does not change permissions assigned to other Staff accounts. Existing Warden and Accountant accounts are treated as Staff for compatibility. Staff and Student demo account credentials are refreshed on each server startup.

## Staff permissions

Sign in as Admin and open **Staff Management** to create or edit Staff accounts. Each Staff account has its own Login ID, password, contact details, active status, role profile, and module/action permissions. Use **Assign Permissions** to update access independently for Dashboard, Students, Rooms, Attendance, Mess, Notices, Payments, Requests, Complaints, and Reports.

Permissions are stored in `staff_details`, `roles`, `permissions`, and `staff_permissions`. Admin can assign tasks to a Staff member in the Staff directory; Staff can update only the status of their own tasks from the dashboard, and task statuses appear in Reports. The application initializes these tables, `staff_tasks`, and the permission catalog from `src/main/resources/schema.sql`; the standalone `database.sql` contains the same setup for a fresh database. Staff permissions are returned at login and rechecked against the database for protected state reads and writes, so hiding a sidebar item is not the security boundary. Existing Admin and Student flows remain role-based.

The Warden, Mess Manager, Accountant, Security, and General role profiles prefill a suggested permission set in the Admin form. Admin can change any checkbox before saving; the selected permissions, not the role profile, determine access.

Staff permissions follow these safety limits: Student records can only be viewed and verified (not added, edited, or deleted); rooms and room allotments are read-only; payment records are view-only; and Staff can submit notice drafts but cannot publish them. Staff can process only Leave and Room Change requests, and can update complaint status without changing or deleting complaint details. Attendance corrections, room-maintenance issues, and mess problems can be submitted to Admin from the Staff Requests page.
