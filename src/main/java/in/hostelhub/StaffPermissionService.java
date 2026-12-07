package in.hostelhub;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;

@Service
public class StaffPermissionService {
    private final JdbcTemplate jdbc;

    public StaffPermissionService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public Map<String, Set<String>> permissionsFor(long userId) {
        Map<String, Set<String>> permissions = new LinkedHashMap<>();
        jdbc.query("SELECT p.module_key, p.action_key FROM staff_permissions sp " +
                "JOIN staff_details sd ON sd.id = sp.staff_id " +
                "JOIN permissions p ON p.id = sp.permission_id WHERE sd.user_id = ? AND sp.enabled = TRUE",
            (RowCallbackHandler) rs -> {
                String module = rs.getString("module_key"), action = rs.getString("action_key");
                if (isGrantable(module, action)) {
                    permissions.computeIfAbsent(module, ignored -> new LinkedHashSet<>()).add(action);
                }
            }, userId);
        return permissions;
    }

    public boolean allows(Map<String, Set<String>> permissions, String module, String action) {
        return isGrantable(module, action) && permissions.getOrDefault(module, Set.of()).contains(action);
    }

    public boolean isGrantable(String module, String action) {
        return switch (module) {
            case "dashboard", "rooms", "payments", "reports" -> "view".equals(action);
            case "students" -> Set.of("view", "edit").contains(action);
            case "attendance" -> Set.of("view", "add").contains(action);
            case "mess" -> Set.of("view", "add", "edit", "delete").contains(action);
            case "notices" -> Set.of("view", "add").contains(action);
            case "requests" -> Set.of("view", "add", "edit", "approve", "reject").contains(action);
            case "complaints" -> Set.of("view", "edit").contains(action);
            default -> false;
        };
    }

    public Long staffIdForUser(long userId) {
        return jdbc.query("SELECT id FROM staff_details WHERE user_id = ? AND active = TRUE",
            rs -> rs.next() ? rs.getLong(1) : null, userId);
    }

    public boolean hasStaffRecord(long userId) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM staff_details WHERE user_id = ?", Integer.class, userId);
        return count != null && count > 0;
    }

    public boolean isActive(long userId) {
        return jdbc.query("SELECT active FROM staff_details WHERE user_id = ?",
            rs -> !rs.next() || rs.getBoolean(1), userId);
    }
}
