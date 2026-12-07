package in.hostelhub;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import jakarta.servlet.http.HttpSession;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/staff")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"}, allowCredentials = "true")
public class StaffManagementController {
    private static final Pattern USERNAME = Pattern.compile("[a-z0-9._@+-]{3,40}");
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final List<String> MODULES = List.of("dashboard", "students", "rooms", "attendance", "mess", "notices", "payments", "requests", "complaints", "reports");
    private static final List<String> ACTIONS = List.of("view", "add", "edit", "delete", "approve", "reject");
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final StaffPermissionService permissionService;

    public StaffManagementController(JdbcTemplate jdbc, PasswordEncoder passwords, StaffPermissionService permissionService) {
        this.jdbc = jdbc; this.passwords = passwords; this.permissionService = permissionService;
    }

    @GetMapping
    public ResponseEntity<?> list(HttpSession session) {
        if (!isAdmin(session)) return forbidden();
        var rows = jdbc.query("SELECT sd.id, sd.user_id, sd.full_name, sd.email, sd.mobile, sd.designation, sd.active, " +
                "u.username, r.role_key, r.role_name FROM staff_details sd JOIN app_users u ON u.id = sd.user_id " +
                "LEFT JOIN roles r ON r.id = sd.role_id ORDER BY sd.full_name",
            (rs, n) -> {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", rs.getLong("id")); row.put("userId", rs.getLong("user_id")); row.put("fullName", rs.getString("full_name"));
                row.put("email", rs.getString("email")); row.put("mobile", rs.getString("mobile")); row.put("designation", rs.getString("designation"));
                row.put("active", rs.getBoolean("active")); row.put("username", rs.getString("username"));
                row.put("roleKey", rs.getString("role_key")); row.put("roleName", rs.getString("role_name"));
                row.put("permissions", permissionService.permissionsFor(rs.getLong("user_id")));
                row.put("tasks", tasksFor(rs.getLong("id")));
                return row;
            });
        return ResponseEntity.ok(Map.of("staff", rows, "modules", MODULES, "actions", ACTIONS,
            "roles", jdbc.query("SELECT role_key, role_name FROM roles ORDER BY role_name", (rs, n) -> Map.of("key", rs.getString(1), "name", rs.getString(2)))));
    }

    @PostMapping
    @Transactional
    public ResponseEntity<?> create(@RequestBody Map<String, Object> request, HttpSession session) {
        if (!isAdmin(session)) return forbidden();
        List<String> permissionKeys;
        try {
            permissionKeys = permissionKeys(request.get("permissions"));
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("error", exception.getMessage()));
        }
        String username = string(request, "username").toLowerCase(Locale.ROOT);
        String password = string(request, "password");
        String fullName = string(request, "fullName");
        String email = string(request, "email").toLowerCase(Locale.ROOT);
        String mobile = string(request, "mobile");
        String designation = string(request, "designation");
        String roleKey = string(request, "roleKey").toUpperCase(Locale.ROOT);
        if (!USERNAME.matcher(username).matches() || password.length() < 8 || password.length() > 72 ||
                fullName.length() < 2 || fullName.length() > 80 || !EMAIL.matcher(email).matches() ||
                mobile.length() < 7 || mobile.length() > 20 || designation.isBlank() || designation.length() > 80) {
            return ResponseEntity.badRequest().body(Map.of("error", "Enter valid staff details and a password of at least 8 characters."));
        }
        Long roleId = jdbc.query("SELECT id FROM roles WHERE role_key = ?", rs -> rs.next() ? rs.getLong(1) : null, roleKey);
        if (roleId == null) return ResponseEntity.badRequest().body(Map.of("error", "Select a valid Staff role profile."));
        try {
            List<Map<String, Object>> existingUsers = jdbc.query("SELECT id, role FROM app_users WHERE username = ?", (rs, n) -> Map.of("id", rs.getLong("id"), "role", rs.getString("role")), username);
            Long userId;
            if (!existingUsers.isEmpty()) {
                userId = ((Number) existingUsers.get(0).get("id")).longValue();
                if (!"STAFF".equals(existingUsers.get(0).get("role")) || permissionService.hasStaffRecord(userId))
                    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "Login ID is already assigned to another account."));
                jdbc.update("UPDATE app_users SET password_hash = ?, display_name = ? WHERE id = ?", passwords.encode(password), fullName, userId);
            } else {
                jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, 'STAFF')",
                    username, passwords.encode(password), fullName);
                userId = jdbc.queryForObject("SELECT id FROM app_users WHERE username = ?", Long.class, username);
            }
            boolean active = !Boolean.FALSE.equals(request.get("active"));
            jdbc.update("INSERT INTO staff_details (user_id, role_id, full_name, email, mobile, designation, active) VALUES (?, ?, ?, ?, ?, ?, ?)", userId, roleId, fullName, email, mobile, designation, active);
            Long staffId = jdbc.queryForObject("SELECT id FROM staff_details WHERE user_id = ?", Long.class, userId);
            replacePermissions(staffId, permissionKeys);
            return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", staffId));
        } catch (DuplicateKeyException exception) {
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "Login ID or Email is already in use."));
        }
    }

    @PutMapping("/{staffId}")
    @Transactional
    public ResponseEntity<?> update(@PathVariable long staffId, @RequestBody Map<String, Object> request, HttpSession session) {
        if (!isAdmin(session)) return forbidden();
        List<String> permissionKeys;
        try {
            permissionKeys = permissionKeys(request.get("permissions"));
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("error", exception.getMessage()));
        }
        String fullName = string(request, "fullName"), email = string(request, "email").toLowerCase(Locale.ROOT);
        String mobile = string(request, "mobile"), designation = string(request, "designation"), roleKey = string(request, "roleKey").toUpperCase(Locale.ROOT);
        if (fullName.length() < 2 || fullName.length() > 80 || !EMAIL.matcher(email).matches() || mobile.length() < 7 || mobile.length() > 20 || designation.isBlank() || designation.length() > 80)
            return ResponseEntity.badRequest().body(Map.of("error", "Enter valid staff details."));
        String password = string(request, "password");
        if (!password.isBlank() && (password.length() < 8 || password.length() > 72))
            return ResponseEntity.badRequest().body(Map.of("error", "Password must be 8-72 characters."));
        try {
            Long roleId = jdbc.query("SELECT id FROM roles WHERE role_key = ?", rs -> rs.next() ? rs.getLong(1) : null, roleKey);
            if (roleId == null) return ResponseEntity.badRequest().body(Map.of("error", "Select a valid Staff role profile."));
            boolean active = !Boolean.FALSE.equals(request.get("active"));
            int updated = jdbc.update("UPDATE staff_details SET full_name = ?, email = ?, mobile = ?, designation = ?, role_id = ?, active = ? WHERE id = ?", fullName, email, mobile, designation, roleId, active, staffId);
            if (updated == 0) return ResponseEntity.notFound().build();
            jdbc.update("UPDATE app_users SET display_name = ? WHERE id = (SELECT user_id FROM staff_details WHERE id = ?)", fullName, staffId);
            if (!password.isBlank()) {
                jdbc.update("UPDATE app_users SET password_hash = ? WHERE id = (SELECT user_id FROM staff_details WHERE id = ?)", passwords.encode(password), staffId);
            }
            replacePermissions(staffId, permissionKeys);
            return ResponseEntity.noContent().build();
        } catch (DuplicateKeyException exception) {
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "That Email is already assigned to another Staff member."));
        }
    }

    @PutMapping("/{staffId}/status")
    public ResponseEntity<?> status(@PathVariable long staffId, @RequestBody Map<String, Boolean> request, HttpSession session) {
        if (!isAdmin(session)) return forbidden();
        int updated = jdbc.update("UPDATE staff_details SET active = ? WHERE id = ?", Boolean.TRUE.equals(request.get("active")), staffId);
        if (updated == 0) return ResponseEntity.notFound().build();
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{staffId}/permissions")
    @Transactional
    public ResponseEntity<?> permissions(@PathVariable long staffId, @RequestBody Map<String, Object> request, HttpSession session) {
        if (!isAdmin(session)) return forbidden();
        List<String> permissionKeys;
        try {
            permissionKeys = permissionKeys(request.get("permissions"));
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("error", exception.getMessage()));
        }
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM staff_details WHERE id = ?", Integer.class, staffId);
        if (count == null || count == 0) return ResponseEntity.notFound().build();
        replacePermissions(staffId, permissionKeys);
        return ResponseEntity.noContent().build();
    }

    private List<String> permissionKeys(Object raw) {
        if (!(raw instanceof List<?> list)) {
            throw new IllegalArgumentException("Permissions must be provided as a list.");
        }
        LinkedHashSet<String> selected = new LinkedHashSet<>();
        for (Object value : list) {
            if (!(value instanceof String key)) {
                throw new IllegalArgumentException("Each permission must be a module:action string.");
            }
            String[] pair = key.split(":", -1);
            if (pair.length != 2 || !MODULES.contains(pair[0]) || !ACTIONS.contains(pair[1])) {
                throw new IllegalArgumentException("An invalid module permission was provided.");
            }
            if (!permissionService.isGrantable(pair[0], pair[1])) {
                throw new IllegalArgumentException("Staff cannot be assigned " + pair[1] + " access for " + pair[0] + ".");
            }
            selected.add(key);
        }
        return new ArrayList<>(selected);
    }

    private void replacePermissions(long staffId, List<String> selected) {
        jdbc.update("UPDATE staff_permissions SET enabled = FALSE WHERE staff_id = ?", staffId);
        for (String value : selected) {
            String[] pair = value.split(":", 2);
            Long permissionId = jdbc.query("SELECT id FROM permissions WHERE module_key = ? AND action_key = ?",
                rs -> rs.next() ? rs.getLong(1) : null, pair[0], pair[1]);
            if (permissionId == null) {
                throw new IllegalStateException("Permission catalog is missing " + value + ".");
            }
            jdbc.update("INSERT INTO staff_permissions (staff_id, permission_id, enabled) VALUES (?, ?, TRUE) " +
                "ON DUPLICATE KEY UPDATE enabled = TRUE", staffId, permissionId);
        }
    }

    private List<Map<String, Object>> tasksFor(long staffId) {
        return jdbc.query("SELECT id, title, description, due_date, status FROM staff_tasks WHERE staff_id = ? ORDER BY created_at DESC, id DESC",
            (rs, n) -> {
                Map<String, Object> task = new LinkedHashMap<>();
                task.put("id", rs.getLong("id")); task.put("title", rs.getString("title"));
                task.put("description", rs.getString("description"));
                java.sql.Date dueDate = rs.getDate("due_date");
                task.put("dueDate", dueDate == null ? "" : dueDate.toLocalDate().toString());
                task.put("status", rs.getString("status"));
                return task;
            }, staffId);
    }

    private static String string(Map<String, ?> request, String key) { Object value = request.get(key); return value == null ? "" : String.valueOf(value).trim(); }
    private static boolean isAdmin(HttpSession session) { return "ADMIN".equals(session.getAttribute("role")); }
    private static ResponseEntity<Map<String, String>> forbidden() { return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Admin access required.")); }
}
