package in.hostelhub;

import java.sql.Date;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"}, allowCredentials = "true")
public class StaffTaskController {
    private static final List<String> STATUSES = List.of("Pending", "In Progress", "Completed");
    private final JdbcTemplate jdbc;
    private final StaffPermissionService staffPermissions;

    public StaffTaskController(JdbcTemplate jdbc, StaffPermissionService staffPermissions) {
        this.jdbc = jdbc;
        this.staffPermissions = staffPermissions;
    }

    @GetMapping("/admin/staff/{staffId}/tasks")
    public ResponseEntity<?> listForAdmin(@PathVariable long staffId, HttpSession session) {
        if (!isAdmin(session)) return adminRequired();
        if (!staffExists(staffId)) return ResponseEntity.notFound().build();
        return ResponseEntity.ok(Map.of("tasks", tasksFor(staffId)));
    }

    @PostMapping("/admin/staff/{staffId}/tasks")
    public ResponseEntity<?> assign(@PathVariable long staffId, @RequestBody Map<String, String> request, HttpSession session) {
        if (!isAdmin(session)) return adminRequired();
        if (!staffExists(staffId)) return ResponseEntity.notFound().build();
        String title = request.getOrDefault("title", "").trim();
        String description = request.getOrDefault("description", "").trim();
        String dueDateText = request.getOrDefault("dueDate", "").trim();
        if (title.isBlank() || title.length() > 120 || description.length() > 1000) {
            return ResponseEntity.badRequest().body(Map.of("error", "Task title and description must be within their allowed lengths."));
        }
        Date dueDate = null;
        if (!dueDateText.isBlank()) {
            try {
                dueDate = Date.valueOf(LocalDate.parse(dueDateText));
            } catch (DateTimeParseException exception) {
                return ResponseEntity.badRequest().body(Map.of("error", "Enter a valid task due date."));
            }
        }
        jdbc.update("INSERT INTO staff_tasks (staff_id, title, description, due_date, status) VALUES (?, ?, ?, ?, 'Pending')",
            staffId, title, description, dueDate);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("tasks", tasksFor(staffId)));
    }

    @GetMapping("/staff/tasks")
    public ResponseEntity<?> listForStaff(HttpSession session) {
        Long staffId = activeStaffId(session);
        if (staffId == null) return staffRequired();
        return ResponseEntity.ok(Map.of("tasks", tasksFor(staffId)));
    }

    @PutMapping("/staff/tasks/{taskId}")
    public ResponseEntity<?> updateOwnTask(@PathVariable long taskId, @RequestBody Map<String, String> request, HttpSession session) {
        Long staffId = activeStaffId(session);
        if (staffId == null) return staffRequired();
        String status = request.getOrDefault("status", "");
        if (!STATUSES.contains(status)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Choose Pending, In Progress, or Completed."));
        }
        int updated = jdbc.update("UPDATE staff_tasks SET status = ? WHERE id = ? AND staff_id = ?", status, taskId, staffId);
        if (updated == 0) return ResponseEntity.notFound().build();
        return ResponseEntity.ok(Map.of("tasks", tasksFor(staffId)));
    }

    private List<Map<String, Object>> tasksFor(long staffId) {
        return jdbc.query("SELECT id, title, description, due_date, status FROM staff_tasks WHERE staff_id = ? ORDER BY created_at DESC, id DESC",
            (rs, row) -> {
                Map<String, Object> task = new LinkedHashMap<>();
                task.put("id", rs.getLong("id"));
                task.put("title", rs.getString("title"));
                task.put("description", rs.getString("description"));
                Date dueDate = rs.getDate("due_date");
                task.put("dueDate", dueDate == null ? "" : dueDate.toLocalDate().toString());
                task.put("status", rs.getString("status"));
                return task;
            }, staffId);
    }

    private boolean staffExists(long staffId) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM staff_details WHERE id = ?", Integer.class, staffId);
        return count != null && count > 0;
    }

    private Long activeStaffId(HttpSession session) {
        if (!"STAFF".equals(session.getAttribute("role"))) return null;
        Object userId = session.getAttribute("userId");
        return userId instanceof Number number ? staffPermissions.staffIdForUser(number.longValue()) : null;
    }

    private static boolean isAdmin(HttpSession session) {
        return "ADMIN".equals(session.getAttribute("role"));
    }

    private static ResponseEntity<Map<String, String>> adminRequired() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Admin access required."));
    }

    private static ResponseEntity<Map<String, String>> staffRequired() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "An active Staff account is required."));
    }
}
