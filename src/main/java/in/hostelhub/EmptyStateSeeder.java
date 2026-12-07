package in.hostelhub;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class EmptyStateSeeder implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public EmptyStateSeeder(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM hostel_app_state WHERE id = 1", Integer.class);
        if (count == null || count == 0) {
            jdbc.update("INSERT INTO hostel_app_state (id, app_data, app_settings) " +
                    "VALUES (1, CAST(? AS JSON), CAST(? AS JSON))",
                "{\"students\":[],\"rooms\":[],\"payments\":[],\"complaints\":[],\"staff\":[],\"activity\":[]}",
                "{\"hostelName\":\"Hostel Hub\",\"adminName\":\"Admin\"}");
        }
    }
}
