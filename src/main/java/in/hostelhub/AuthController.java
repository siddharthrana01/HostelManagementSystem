package in.hostelhub;

import java.util.Map;
import java.util.Locale;
import java.util.regex.Pattern;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"}, allowCredentials = "true")
public class AuthController {
    // Email addresses are accepted as usernames as well as simple usernames.
    private static final Pattern USERNAME_PATTERN = Pattern.compile("[a-z0-9._@+-]{3,40}");
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final StaffPermissionService staffPermissions;

    public AuthController(JdbcTemplate jdbc, PasswordEncoder passwordEncoder, StaffPermissionService staffPermissions) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.staffPermissions = staffPermissions;
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> request, HttpSession session) {
        String username = request.getOrDefault("username", "").trim().toLowerCase(Locale.ROOT);
        String password = request.getOrDefault("password", "");
        var users = jdbc.query("SELECT id, username, password_hash, display_name, role FROM app_users WHERE username = ?",
            (rs, row) -> Map.<String, Object>of(
                "id", rs.getLong("id"),
                "username", rs.getString("username"),
                "passwordHash", rs.getString("password_hash"),
                "displayName", rs.getString("display_name"),
                "role", rs.getString("role")), username);

        if (users.isEmpty() || !passwordEncoder.matches(password, (String) users.get(0).get("passwordHash"))) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", "Username or password is incorrect."));
        }

        var user = users.get(0);
        long userId = ((Number) user.get("id")).longValue();
        String storedRole = (String) user.get("role");
        if ("STAFF".equals(normalizeRole(storedRole)) && staffPermissions.hasStaffRecord(userId) && !staffPermissions.isActive(userId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "This Staff account is inactive. Contact Admin."));
        }
        session.setAttribute("userId", user.get("id"));
        session.setAttribute("username", user.get("username"));
        session.setAttribute("displayName", user.get("displayName"));
        String role = effectiveLoginRole(storedRole, username, staffPermissions.hasStaffRecord(userId));
        session.setAttribute("role", role);
        return ResponseEntity.ok(authUser(userId, user.get("username"), user.get("displayName"), role));
    }

    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody Map<String, String> request, HttpSession session) {
        String username = request.getOrDefault("username", "").trim().toLowerCase(Locale.ROOT);
        String displayName = request.getOrDefault("displayName", "").trim();
        String password = request.getOrDefault("password", "");

        if (!USERNAME_PATTERN.matcher(username).matches()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username must be 3-40 characters using letters, numbers, email @, dot, dash or underscore."));
        }
        if (displayName.length() < 2 || displayName.length() > 80) {
            return ResponseEntity.badRequest().body(Map.of("error", "Name must be 2-80 characters."));
        }
        if (password.length() < 8 || password.length() > 72) {
            return ResponseEntity.badRequest().body(Map.of("error", "Password must be 8-72 characters."));
        }
        try {
            jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)",
                username, passwordEncoder.encode(password), displayName, "STUDENT");
        } catch (DuplicateKeyException exception) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(Map.of("error", "That username is already registered."));
        }

        session.setAttribute("userId", jdbc.queryForObject("SELECT id FROM app_users WHERE username = ?", Long.class, username));
        session.setAttribute("username", username);
        session.setAttribute("displayName", displayName);
        session.setAttribute("role", "STUDENT");
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(Map.of("username", username, "displayName", displayName, "role", "STUDENT"));
    }

    @GetMapping("/users")
    public ResponseEntity<?> users(HttpSession session) {
        if (!"ADMIN".equals(session.getAttribute("role"))) return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Admin access required."));
        return ResponseEntity.ok(jdbc.query("SELECT u.username, u.display_name, u.role, EXISTS(SELECT 1 FROM staff_details sd WHERE sd.user_id = u.id) managed_staff FROM app_users u ORDER BY u.display_name", (rs, row) -> {
            String username = rs.getString("username");
            return Map.of("username", username, "displayName", rs.getString("display_name"), "role", effectiveLoginRole(rs.getString("role"), username, rs.getBoolean("managed_staff")));
        }));
    }

    @PostMapping("/users")
    public ResponseEntity<?> createUser(@RequestBody Map<String, String> request, HttpSession session) {
        if (!"ADMIN".equals(session.getAttribute("role"))) return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Admin access required."));
        String username = request.getOrDefault("username", "").trim().toLowerCase(Locale.ROOT);
        String displayName = request.getOrDefault("displayName", "").trim();
        String password = request.getOrDefault("password", "");
        String role = request.getOrDefault("role", "STAFF").trim().toUpperCase(Locale.ROOT);
        if (!USERNAME_PATTERN.matcher(username).matches() || displayName.length() < 2 || displayName.length() > 80 || password.length() < 8 || password.length() > 72 || !("STAFF".equals(role) || "STUDENT".equals(role))) {
            return ResponseEntity.badRequest().body(Map.of("error", "Provide a valid name, username, password (8-72 characters) and Student or Staff role."));
        }
        try {
            jdbc.update("INSERT INTO app_users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)", username, passwordEncoder.encode(password), displayName, role);
        } catch (DuplicateKeyException exception) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "That username is already registered."));
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("username", username, "displayName", displayName, "role", role));
    }

    @GetMapping("/me")
    public ResponseEntity<?> currentUser(HttpSession session) {
        if (session.getAttribute("userId") == null) return unauthorized();
        long userId = ((Number) session.getAttribute("userId")).longValue();
        if ("STAFF".equals(session.getAttribute("role")) && staffPermissions.hasStaffRecord(userId) && !staffPermissions.isActive(userId)) {
            session.invalidate();
            return unauthorized();
        }
        return ResponseEntity.ok(authUser(userId, session.getAttribute("username"), session.getAttribute("displayName"), session.getAttribute("role")));
    }

    @PutMapping("/profile")
    public ResponseEntity<?> updateOwnProfile(@RequestBody Map<String, String> request, HttpSession session) {
        Object userId = session.getAttribute("userId");
        if (userId == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Please sign in to continue."));
        if ("STAFF".equals(session.getAttribute("role")) && staffPermissions.hasStaffRecord(((Number) userId).longValue()) && !staffPermissions.isActive(((Number) userId).longValue()))
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "This Staff account is inactive."));
        String displayName = request.getOrDefault("displayName", "").trim();
        if (displayName.length() < 2 || displayName.length() > 80) return ResponseEntity.badRequest().body(Map.of("error", "Name must be 2-80 characters."));
        jdbc.update("UPDATE app_users SET display_name = ? WHERE id = ?", displayName, userId);
        session.setAttribute("displayName", displayName);
        return ResponseEntity.ok(authUser(((Number) userId).longValue(), session.getAttribute("username"), displayName, session.getAttribute("role")));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpSession session) {
        session.invalidate();
        return ResponseEntity.noContent().build();
    }

    private Map<String, Object> publicUser(Map<String, Object> user) {
        return Map.of("username", user.get("username"),
            "displayName", user.get("displayName"), "role", user.get("role"));
    }

    private String normalizeRole(String role) {
        if ("WARDEN".equals(role) || "ACCOUNTANT".equals(role)) return "STAFF";
        return role;
    }

    private String effectiveLoginRole(String role, String username, boolean managedStaff) {
        String normalized = normalizeRole(role);
        if ("STAFF".equals(normalized) && managedStaff) return "STAFF";
        if (!"ADMIN".equals(normalized) && username.contains("@")) return "STUDENT";
        return normalized;
    }

    private Map<String, Object> authUser(long userId, Object username, Object displayName, Object roleValue) {
        String role = String.valueOf(roleValue);
        Map<String, Object> result = new java.util.LinkedHashMap<>();
        result.put("username", username); result.put("displayName", displayName); result.put("role", role);
        result.put("staffId", staffPermissions.staffIdForUser(userId));
        result.put("permissions", "STAFF".equals(role) ? staffPermissions.permissionsFor(userId) : Map.of());
        return result;
    }

    private ResponseEntity<Map<String, String>> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .body(Map.of("error", "Please sign in to continue."));
    }
}
