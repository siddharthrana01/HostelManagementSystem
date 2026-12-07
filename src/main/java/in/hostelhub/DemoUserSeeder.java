package in.hostelhub;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class DemoUserSeeder implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;

    public DemoUserSeeder(JdbcTemplate jdbc, PasswordEncoder passwordEncoder) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        addIfMissing("admin", "admin123", "Hostel Admin", "ADMIN");
        jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?) " +
                "ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), display_name = VALUES(display_name), role = VALUES(role)",
            "staff", passwordEncoder.encode("staff123"), "Hostel Staff", "STAFF");
        seedDemoStaffPermissions();
        jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?) " +
                "ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), display_name = VALUES(display_name), role = VALUES(role)",
            "student", passwordEncoder.encode("student123"), "Hostel Student", "STUDENT");
    }

    private void seedDemoStaffPermissions() {
        Long userId = jdbc.queryForObject("SELECT id FROM app_users WHERE username = 'staff'", Long.class);
        Integer staffCount = jdbc.queryForObject("SELECT COUNT(*) FROM staff_details WHERE user_id = ?", Integer.class, userId);
        if (staffCount == null || staffCount == 0) {
            Long roleId = jdbc.queryForObject("SELECT id FROM roles WHERE role_key = 'WARDEN'", Long.class);
            jdbc.update("INSERT INTO staff_details (user_id, role_id, full_name, email, mobile, designation, active) " +
                    "VALUES (?, ?, 'Hostel Staff', 'hostelhub-demo-staff@hostelhub.in', '0000000000', 'Hostel Warden', TRUE)",
                userId, roleId);
        }
        Long staffId = jdbc.queryForObject("SELECT id FROM staff_details WHERE user_id = ?", Long.class, userId);
        Integer demoStaff = jdbc.queryForObject("SELECT COUNT(*) FROM staff_details WHERE id = ? AND email = ?",
            Integer.class, staffId, "hostelhub-demo-staff@hostelhub.in");
        Integer migrated = jdbc.queryForObject("SELECT COUNT(*) FROM app_migrations WHERE migration_key = ?",
            Integer.class, "demo-staff-warden-permissions-v2");
        if (demoStaff != null && demoStaff > 0 && migrated != null && migrated == 0) {
            jdbc.update("INSERT INTO staff_permissions (staff_id, permission_id, enabled) " +
                    "SELECT ?, id, TRUE FROM permissions WHERE " +
                    "(module_key = 'dashboard' AND action_key = 'view') OR " +
                    "(module_key = 'students' AND action_key IN ('view', 'edit')) OR " +
                    "(module_key = 'rooms' AND action_key = 'view') OR " +
                    "(module_key = 'attendance' AND action_key IN ('view', 'add')) OR " +
                    "(module_key = 'mess' AND action_key IN ('view', 'add', 'edit', 'delete')) OR " +
                    "(module_key = 'notices' AND action_key IN ('view', 'add')) OR " +
                    "(module_key = 'payments' AND action_key = 'view') OR " +
                    "(module_key = 'requests' AND action_key IN ('view', 'add', 'edit', 'approve', 'reject')) OR " +
                    "(module_key = 'complaints' AND action_key IN ('view', 'edit')) OR " +
                    "(module_key = 'reports' AND action_key = 'view') " +
                    "ON DUPLICATE KEY UPDATE enabled = TRUE",
                staffId);
            jdbc.update("INSERT INTO app_migrations (migration_key) VALUES (?)",
                "demo-staff-warden-permissions-v2");
        }
    }

    private void addIfMissing(String username, String password, String displayName, String role) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM app_users WHERE username = ?", Integer.class, username);
        if (count != null && count > 0) return;
        jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)",
            username, passwordEncoder.encode(password), displayName, role);
    }
}
