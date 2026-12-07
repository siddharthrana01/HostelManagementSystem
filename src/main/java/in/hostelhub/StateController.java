package in.hostelhub;

import java.util.List;
import java.util.Map;
import java.util.Set;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

@RestController
@RequestMapping("/api/state")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"}, allowCredentials = "true")
public class StateController {
    private static final List<String> STAFF_REQUEST_TYPES = List.of(
        "ATTENDANCE_CORRECTION", "ROOM_MAINTENANCE", "MESS_COMPLAINT"
    );
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final StaffPermissionService staffPermissions;

    public StateController(JdbcTemplate jdbc, ObjectMapper mapper, StaffPermissionService staffPermissions) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.staffPermissions = staffPermissions;
    }

    @GetMapping
    public ResponseEntity<?> getState(HttpSession session) {
        String role = role(session);
        if (role == null) return unauthorized();

        List<Map<String, String>> rows = jdbc.query(
            "SELECT app_data, app_settings FROM hostel_app_state WHERE id = 1",
            (rs, rowNum) -> Map.of("data", rs.getString("app_data"), "settings", rs.getString("app_settings")));
        if (rows.isEmpty()) return ResponseEntity.ok(Map.of());

        ObjectNode data = (ObjectNode) readJson(rows.get(0).get("data")).deepCopy();
        if ("STAFF".equals(role)) {
            long userId = ((Number) session.getAttribute("userId")).longValue();
            if (!staffPermissions.isActive(userId)) return unauthorized();
            restrictStaffState(data, staffPermissions.permissionsFor(userId), (String) session.getAttribute("username"));
        }
        if ("STUDENT".equals(role)) {
            String username = (String) session.getAttribute("username");
            JsonNode allStudents = data.path("students");
            JsonNode ownStudent = findLinkedStudent(allStudents, username, (String) session.getAttribute("displayName"));
            String studentId = ownStudent == null ? username : ownStudent.path("id").asText(username);
            data.put("studentProfileLinked", ownStudent != null);
            data.set("students", only(allStudents, row -> row.path("id").asText().equals(studentId)));
            JsonNode allRooms = data.path("rooms");
            String roomId = ownStudent == null ? "" : ownStudent.path("roomId").asText("");
            data.set("rooms", only(allRooms, row -> !roomId.isBlank() && row.path("id").asText().equals(roomId)));
            for (String field : List.of("payments", "attendance", "messAttendance")) {
                JsonNode records = data.path(field);
                data.set(field, only(records, row -> studentId.equals(row.path("studentId").asText()) || username.equals(row.path("studentId").asText())));
            }
            JsonNode allComplaints = data.path("complaints");
            data.set("complaints", only(allComplaints, row -> username.equals(row.path("createdBy").asText()) ||
                studentId.equals(row.path("studentId").asText()) || username.equals(row.path("studentId").asText())));
            JsonNode allHistory = data.path("roomHistory");
            data.set("roomHistory", only(allHistory, row -> studentId.equals(row.path("studentId").asText()) || username.equals(row.path("studentId").asText())));
            JsonNode allRequests = data.path("studentRequests");
            data.set("studentRequests", only(allRequests, row -> username.equals(row.path("username").asText())));
            for (String field : List.of("staff", "activity")) data.putArray(field);
        }
        return ResponseEntity.ok(Map.of("data", data, "settings", readJson(rows.get(0).get("settings"))));
    }

    @PutMapping
    public ResponseEntity<?> saveState(@RequestBody Map<String, Object> state, HttpSession session)
            throws JsonProcessingException {
        String role = role(session);
        if (role == null) return unauthorized();

        Object data = state.get("data");
        Object settings = state.get("settings");
        if (!(data instanceof Map) || !(settings instanceof Map)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Both data and settings are required."));
        }

        JsonNode submittedData = mapper.valueToTree(data);
        JsonNode submittedSettings = mapper.valueToTree(settings);
        if (!"ADMIN".equals(role)) {
            List<Map<String, String>> rows = jdbc.query(
                "SELECT app_data, app_settings FROM hostel_app_state WHERE id = 1",
                (rs, rowNum) -> Map.of("data", rs.getString("app_data"), "settings", rs.getString("app_settings")));
            if (rows.isEmpty()) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "An admin must initialize the hostel records first."));
            }

            ObjectNode merged = (ObjectNode) readJson(rows.get(0).get("data")).deepCopy();
            JsonNode submittedObject = submittedData;
            if (!(submittedObject instanceof ObjectNode)) {
                return ResponseEntity.badRequest().body(Map.of("error", "Invalid data object."));
            }
            ObjectNode submitted = (ObjectNode) submittedObject;
            if ("STUDENT".equals(role)) {
                String username = (String) session.getAttribute("username");
                JsonNode ownStudent = findLinkedStudent(merged.path("students"), username, (String) session.getAttribute("displayName"));
                String studentId = ownStudent == null ? username : ownStudent.path("id").asText(username);
                appendStudentComplaints(submitted, merged, username, studentId, (String) session.getAttribute("displayName"));
                appendStudentRequests(submitted, merged, username, studentId);
            } else if ("STAFF".equals(role)) {
                long userId = ((Number) session.getAttribute("userId")).longValue();
                if (!staffPermissions.isActive(userId)) return unauthorized();
                Map<String, Set<String>> permissions = staffPermissions.permissionsFor(userId);
                applyStaffChanges(submitted, merged, permissions, (String) session.getAttribute("username"));
                appendStaffNoticeRequests(submitted, merged, (String) session.getAttribute("username"), permissions);
            } else {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "Your role cannot change these records."));
            }
            submittedData = merged;
            submittedSettings = readJson(rows.get(0).get("settings"));
        }

        String dataJson = mapper.writeValueAsString(submittedData);
        String settingsJson = mapper.writeValueAsString(submittedSettings);
        jdbc.update("INSERT INTO hostel_app_state (id, app_data, app_settings) VALUES (1, CAST(? AS JSON), CAST(? AS JSON)) " +
                "ON DUPLICATE KEY UPDATE app_data = CAST(? AS JSON), app_settings = CAST(? AS JSON)",
            dataJson, settingsJson, dataJson, settingsJson);
        return ResponseEntity.noContent().build();
    }

    private void copyField(ObjectNode source, ObjectNode target, String field) {
        if (source.has(field)) target.set(field, source.get(field));
    }

    private void restrictStaffState(ObjectNode data, Map<String, Set<String>> permissions, String username) {
        boolean students = staffPermissions.allows(permissions, "students", "view");
        boolean rooms = staffPermissions.allows(permissions, "rooms", "view");
        boolean attendance = staffPermissions.allows(permissions, "attendance", "view");
        boolean mess = staffPermissions.allows(permissions, "mess", "view");
        boolean notices = staffPermissions.allows(permissions, "notices", "view");
        boolean payments = staffPermissions.allows(permissions, "payments", "view");
        boolean requests = staffPermissions.allows(permissions, "requests", "view");
        boolean complaints = staffPermissions.allows(permissions, "complaints", "view");
        boolean reports = staffPermissions.allows(permissions, "reports", "view");
        if (students || attendance || mess || complaints || requests || rooms) {
            var basicStudents = mapper.createArrayNode();
            if (data.path("students").isArray()) for (JsonNode row : data.path("students")) {
                ObjectNode basic = mapper.createObjectNode();
                for (String field : List.of("id", "name", "course", "year", "roomId", "status", "verifiedByStaff", "verifiedAt"))
                    if (row.has(field)) basic.set(field, row.get(field));
                basicStudents.add(basic);
            }
            data.set("students", basicStudents);
        } else data.putArray("students");
        if (!rooms) {
            if (students || attendance || mess) {
                var basicRooms = mapper.createArrayNode();
                if (data.path("rooms").isArray()) for (JsonNode row : data.path("rooms")) {
                    ObjectNode basic = mapper.createObjectNode();
                    for (String field : List.of("id", "number", "floor", "type", "capacity", "status")) if (row.has(field)) basic.set(field, row.get(field));
                    basicRooms.add(basic);
                }
                data.set("rooms", basicRooms);
            } else data.putArray("rooms");
            data.putArray("roomHistory");
        }
        if (!attendance) { data.putArray("attendance"); data.putArray("entryExit"); }
        if (!mess) { data.putArray("messMenu"); data.putArray("messAttendance"); }
        if (!notices) data.putArray("notices");
        if (!payments) data.putArray("payments");
        if (!requests) data.putArray("studentRequests");
        else data.set("studentRequests", only(data.path("studentRequests"), row ->
            List.of("LEAVE", "ROOM_CHANGE").contains(row.path("type").asText()) ||
                (username.equals(row.path("username").asText()) && STAFF_REQUEST_TYPES.contains(row.path("type").asText()))));
        if (!complaints) data.putArray("complaints");
        if (!reports) data.putArray("activity");
        data.putArray("staff");
        data.put("staffPermissions", mapper.valueToTree(permissions));
    }

    private void applyStaffChanges(ObjectNode submitted, ObjectNode merged, Map<String, Set<String>> permissions, String username) {
        Map<String, List<String>> fields = Map.of(
            "students", List.of("students"), "rooms", List.of("rooms", "roomHistory"),
            "attendance", List.of("attendance", "entryExit"), "mess", List.of("messMenu", "messAttendance"),
            "notices", List.of("notices"), "payments", List.of("payments"),
            "requests", List.of("studentRequests"), "complaints", List.of("complaints"));
        for (var module : fields.entrySet()) {
            boolean canView = staffPermissions.allows(permissions, module.getKey(), "view");
            boolean canWrite = List.of("add", "edit", "delete", "approve", "reject").stream().anyMatch(action -> staffPermissions.allows(permissions, module.getKey(), action));
            if (!canWrite && !canView) continue;
            List<String> changed = module.getValue().stream().filter(field -> submitted.has(field) && !submitted.path(field).equals(merged.path(field))).toList();
            if (changed.isEmpty()) continue;
            for (String field : changed) {
                if ("studentRequests".equals(field)) {
                    applyStaffRequestChanges(merged, submitted, permissions, username);
                    continue;
                }
                if (List.of("rooms", "roomHistory", "payments", "notices").contains(field)) {
                    throw forbiddenStaffChange(field);
                }
                if ("students".equals(field)) {
                    mergeStudentVerificationChanges(merged, submitted, permissions);
                    continue;
                }
                if ("complaints".equals(field)) {
                    requireComplaintStatusChanges(merged.path(field), submitted.path(field), permissions);
                    merged.set(field, submitted.get(field).deepCopy());
                    continue;
                }
                if (canView) {
                    requireRecordPermissions(field, merged.path(field), submitted.path(field), module.getKey(), permissions);
                    if (canWrite) merged.set(field, submitted.get(field).deepCopy());
                } else {
                    appendStaffAdds(field, merged, submitted, module.getKey(), permissions);
                }
            }
        }
    }

    private void applyStaffRequestChanges(ObjectNode merged, ObjectNode submitted, Map<String, Set<String>> permissions, String username) {
        Map<String, JsonNode> oldById = recordsByKey("studentRequests", merged.path("studentRequests"));
        Map<String, JsonNode> newById = recordsByKey("studentRequests", submitted.path("studentRequests"));
        for (var entry : newById.entrySet()) {
            JsonNode oldRequest = oldById.get(entry.getKey());
            JsonNode newRequest = entry.getValue();
            if (oldRequest == null) {
                String type = newRequest.path("type").asText();
                if ("EMERGENCY_NOTICE".equals(type)) continue;
                if (!STAFF_REQUEST_TYPES.contains(type) || !username.equals(newRequest.path("username").asText()) ||
                        !"Pending".equals(newRequest.path("status").asText()) ||
                        newRequest.path("details").asText().isBlank() || newRequest.path("details").asText().length() > 1000) {
                    throw forbiddenStaffChange("requests");
                }
                requirePermission(permissions, "requests", "add");
                ObjectNode safe = mapper.createObjectNode();
                safe.put("id", entry.getKey());
                safe.put("username", username);
                safe.put("studentId", "");
                safe.put("type", type);
                safe.put("details", newRequest.path("details").asText().trim());
                safe.put("date", newRequest.path("date").asText(""));
                safe.put("status", "Pending");
                merged.withArray("studentRequests").add(safe);
                continue;
            }
            if (oldRequest.equals(newRequest)) continue;
            if ("EMERGENCY_NOTICE".equals(newRequest.path("type").asText())) continue;
            requireRequestPermissions(oldRequest, newRequest, "requests", permissions);
            for (JsonNode stored : merged.withArray("studentRequests")) {
                if (entry.getKey().equals(stored.path("id").asText())) {
                    ((ObjectNode) stored).setAll((ObjectNode) newRequest);
                    break;
                }
            }
        }
    }

    private void mergeStudentVerificationChanges(ObjectNode merged, ObjectNode submitted, Map<String, Set<String>> permissions) {
        Map<String, JsonNode> oldById = recordsByKey("students", merged.path("students"));
        Map<String, JsonNode> newById = recordsByKey("students", submitted.path("students"));
        if (!oldById.keySet().equals(newById.keySet())) throw forbiddenStaffChange("students");
        for (var entry : oldById.entrySet()) {
            JsonNode oldStudent = entry.getValue(), newStudent = newById.get(entry.getKey());
            if (oldStudent.equals(newStudent)) continue;
            var fields = newStudent.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                if (List.of("verifiedByStaff", "verifiedAt").contains(field.getKey())) continue;
                if (!oldStudent.has(field.getKey()) || !oldStudent.get(field.getKey()).equals(field.getValue())) {
                    throw forbiddenStaffChange("students");
                }
            }
            boolean previouslyVerified = oldStudent.path("verifiedByStaff").asBoolean();
            boolean nowVerified = newStudent.has("verifiedByStaff")
                ? newStudent.path("verifiedByStaff").asBoolean() : previouslyVerified;
            if (previouslyVerified && !nowVerified) throw forbiddenStaffChange("students");
            if (!previouslyVerified && nowVerified) {
                requirePermission(permissions, "students", "edit");
                ((ObjectNode) oldStudent).put("verifiedByStaff", true);
                ((ObjectNode) oldStudent).put("verifiedAt", java.time.Instant.now().toString());
            } else if (newStudent.has("verifiedAt") &&
                    !oldStudent.path("verifiedAt").asText("").equals(newStudent.path("verifiedAt").asText(""))) {
                throw forbiddenStaffChange("students");
            }
        }
    }

    private void requireComplaintStatusChanges(JsonNode oldRows, JsonNode newRows, Map<String, Set<String>> permissions) {
        Map<String, JsonNode> oldById = recordsByKey("complaints", oldRows);
        Map<String, JsonNode> newById = recordsByKey("complaints", newRows);
        if (!oldById.keySet().equals(newById.keySet())) throw forbiddenStaffChange("complaints");
        for (var entry : oldById.entrySet()) {
            JsonNode oldComplaint = entry.getValue(), newComplaint = newById.get(entry.getKey());
            if (oldComplaint.equals(newComplaint)) continue;
            ObjectNode oldDetails = (ObjectNode) oldComplaint.deepCopy();
            ObjectNode newDetails = (ObjectNode) newComplaint.deepCopy();
            oldDetails.remove("status");
            newDetails.remove("status");
            if (!oldDetails.equals(newDetails) ||
                    !List.of("Open", "In Progress", "Resolved").contains(newComplaint.path("status").asText())) {
                throw forbiddenStaffChange("complaints");
            }
            requirePermission(permissions, "complaints", "edit");
        }
    }

    private org.springframework.web.server.ResponseStatusException forbiddenStaffChange(String field) {
        return new org.springframework.web.server.ResponseStatusException(HttpStatus.FORBIDDEN,
            "Staff cannot modify " + field + " records in this way.");
    }

    private void appendStaffAdds(String field, ObjectNode merged, ObjectNode submitted, String module, Map<String, Set<String>> permissions) {
        JsonNode oldRows = merged.path(field), incoming = submitted.path(field);
        if (!incoming.isArray()) return;
        Map<String, JsonNode> oldById = recordsByKey(field, oldRows);
        var target = merged.withArray(field);
        for (var item : recordsByKey(field, incoming).entrySet()) if (!oldById.containsKey(item.getKey())) {
            requireNewRecordPermissions(field, item.getValue(), module, permissions);
            target.add(item.getValue().deepCopy());
        }
    }

    private void requireRecordPermissions(String field, JsonNode oldRows, JsonNode newRows, String module, Map<String, Set<String>> permissions) {
        Map<String, JsonNode> oldById = recordsByKey(field, oldRows), newById = recordsByKey(field, newRows);
        for (var old : oldById.entrySet()) {
            JsonNode next = newById.get(old.getKey());
            if (next == null) { requirePermission(permissions, module, "delete"); continue; }
            if (!old.getValue().equals(next)) {
                if ("studentRequests".equals(field)) {
                    requireRequestPermissions(old.getValue(), next, module, permissions);
                } else {
                    requirePermission(permissions, module, "edit");
                }
            }
        }
        for (var next : newById.entrySet()) if (!oldById.containsKey(next.getKey())) {
            requireNewRecordPermissions(field, next.getValue(), module, permissions);
        }
    }

    private void requireNewRecordPermissions(String field, JsonNode row, String module, Map<String, Set<String>> permissions) {
        if (!"studentRequests".equals(field)) {
            requirePermission(permissions, module, "add");
            return;
        }
        String type = row.path("type").asText();
        requirePermission(permissions, "EMERGENCY_NOTICE".equals(type) ? "notices" : module, "add");
        String status = row.path("status").asText("Pending");
        if (!List.of("Pending", "In Review", "Forwarded to Admin", "Approved", "Rejected").contains(status)) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request status.");
        }
        if ("Approved".equals(status)) requirePermission(permissions, module, "approve");
        else if ("Rejected".equals(status)) requirePermission(permissions, module, "reject");
        else if (!"Pending".equals(status)) requirePermission(permissions, module, "edit");
    }

    private void requireRequestPermissions(JsonNode oldRequest, JsonNode newRequest, String module, Map<String, Set<String>> permissions) {
        if (!List.of("LEAVE", "ROOM_CHANGE").contains(oldRequest.path("type").asText()) ||
                !oldRequest.path("type").asText().equals(newRequest.path("type").asText())) {
            throw forbiddenStaffChange("requests");
        }
        String oldStatus = oldRequest.path("status").asText();
        String newStatus = newRequest.path("status").asText();
        if (!List.of("Pending", "In Review", "Forwarded to Admin", "Approved", "Rejected").contains(newStatus)) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid request status.");
        }
        if (!withoutStatus(oldRequest).equals(withoutStatus(newRequest))) {
            requirePermission(permissions, module, "edit");
        }
        if (oldStatus.equals(newStatus)) return;
        if ("Approved".equals(newStatus)) requirePermission(permissions, module, "approve");
        else if ("Rejected".equals(newStatus)) requirePermission(permissions, module, "reject");
        else requirePermission(permissions, module, "edit");
    }

    private JsonNode withoutStatus(JsonNode request) {
        if (!request.isObject()) return request;
        ObjectNode copy = (ObjectNode) request.deepCopy();
        copy.remove("status");
        return copy;
    }

    private Map<String, JsonNode> recordsByKey(String field, JsonNode rows) {
        Map<String, JsonNode> result = new java.util.LinkedHashMap<>();
        if (!rows.isArray()) return result;
        for (JsonNode row : rows) {
            String key = switch (field) {
                case "attendance", "messAttendance" -> row.path("studentId").asText() + "|" + row.path("date").asText();
                case "roomHistory" -> String.join("|", row.path("studentId").asText(), row.path("date").asText(), row.path("changedAt").asText(), row.path("fromRoom").asText(), row.path("toRoom").asText());
                default -> row.path("id").asText();
            };
            if (key.isBlank()) key = row.toString();
            if (!key.isBlank()) result.put(key, row);
        }
        return result;
    }

    private void requirePermission(Map<String, Set<String>> permissions, String module, String action) {
        if (!staffPermissions.allows(permissions, module, action)) throw new org.springframework.web.server.ResponseStatusException(HttpStatus.FORBIDDEN, "Missing " + action + " permission for " + module + ".");
    }

    private void appendStaffNoticeRequests(ObjectNode submitted, ObjectNode merged, String username, Map<String, Set<String>> permissions) {
        if (!staffPermissions.allows(permissions, "notices", "add")) return;
        JsonNode requests = submitted.path("studentRequests");
        var stored = merged.withArray("studentRequests");
        if (!requests.isArray()) return;
        for (JsonNode request : requests) {
            String id = request.path("id").asText(""), details = request.path("details").asText("").trim();
            boolean exists = false;
            for (JsonNode old : stored) if (id.equals(old.path("id").asText())) { exists = true; break; }
            if (exists || id.isBlank() || !"EMERGENCY_NOTICE".equals(request.path("type").asText()) || details.length() < 4 || details.length() > 1200) continue;
            ObjectNode safe = mapper.createObjectNode(); safe.put("id", id); safe.put("username", username); safe.put("studentId", "");
            safe.put("type", "EMERGENCY_NOTICE"); safe.put("details", details); safe.put("date", request.path("date").asText("")); safe.put("status", "Pending"); stored.add(safe);
        }
    }

    private interface RowFilter { boolean include(JsonNode row); }

    private com.fasterxml.jackson.databind.node.ArrayNode only(JsonNode rows, RowFilter filter) {
        var result = mapper.createArrayNode();
        if (rows.isArray()) rows.forEach(row -> { if (filter.include(row)) result.add(row); });
        return result;
    }

    private JsonNode findLinkedStudent(JsonNode students, String username, String displayName) {
        if (!students.isArray()) return null;
        JsonNode matchedByName = null;
        int nameMatches = 0;
        for (JsonNode student : students) {
            if (username.equalsIgnoreCase(student.path("id").asText()) ||
                    username.equalsIgnoreCase(student.path("email").asText())) return student;
            if (displayName != null && displayName.equalsIgnoreCase(student.path("name").asText())) {
                matchedByName = student;
                nameMatches++;
            }
        }
        return nameMatches == 1 ? matchedByName : null;
    }

    private void appendStudentComplaints(ObjectNode submitted, ObjectNode merged, String username, String studentId, String displayName) {
        JsonNode incoming = submitted.path("complaints");
        var stored = merged.withArray("complaints");
        if (!incoming.isArray()) return;
        for (JsonNode complaint : incoming) {
            String id = complaint.path("id").asText("");
            String title = complaint.path("title").asText("").trim();
            String category = complaint.path("category").asText("Other");
            String description = complaint.path("description").asText("").trim();
            boolean exists = false;
            for (JsonNode saved : stored) if (id.equals(saved.path("id").asText())) { exists = true; break; }
            if (exists || id.isBlank() || title.isBlank() || title.length() > 120 || description.isBlank() || description.length() > 1000 ||
                    !List.of("Maintenance", "Cleanliness", "Internet", "Security", "Food", "Other").contains(category)) continue;
            var safe = mapper.createObjectNode();
            safe.put("id", id);
            safe.put("studentId", studentId);
            safe.put("studentName", displayName);
            safe.put("createdBy", username);
            safe.put("title", title);
            safe.put("category", category);
            safe.put("description", description);
            safe.put("date", complaint.path("date").asText(""));
            safe.put("status", "Open");
            stored.add(safe);
        }
    }

    private void appendStudentRequests(ObjectNode submitted, ObjectNode merged, String username, String studentId) {
        JsonNode incoming = submitted.path("studentRequests");
        var stored = merged.withArray("studentRequests");
        if (!incoming.isArray()) return;
        for (JsonNode request : incoming) {
            String id = request.path("id").asText("");
            String details = request.path("details").asText("").trim();
            double amount = request.path("amount").asDouble(0);
            boolean exists = false;
            for (JsonNode saved : stored) if (id.equals(saved.path("id").asText())) { exists = true; break; }
            String type = request.path("type").asText("");
            boolean validPayment = "PAYMENT".equals(type) && amount > 0 && details.length() <= 160;
            boolean validDetailsRequest = List.of("APPLICATION", "PROFILE_EDIT", "ROOM_CHANGE", "LEAVE").contains(type) && amount == 0 && details.length() <= 1000;
            if (exists || id.isBlank() || details.isBlank() || !(validPayment || validDetailsRequest) ||
                    !username.equals(request.path("username").asText())) continue;
            var safe = mapper.createObjectNode();
            safe.put("id", id);
            safe.put("username", username);
            safe.put("studentId", studentId);
            safe.put("type", type);
            if (validPayment) safe.put("amount", amount);
            safe.put("details", details);
            safe.put("date", request.path("date").asText(""));
            safe.put("status", "Pending");
            stored.add(safe);
        }
    }

    private String role(HttpSession session) {
        String role = (String) session.getAttribute("role");
        if ("WARDEN".equals(role) || "ACCOUNTANT".equals(role)) return "STAFF";
        return role;
    }

    private JsonNode readJson(String value) {
        try {
            return mapper.readTree(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Invalid JSON stored in MySQL.", exception);
        }
    }

    private ResponseEntity<Map<String, String>> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .body(Map.of("error", "Please sign in to continue."));
    }
}
