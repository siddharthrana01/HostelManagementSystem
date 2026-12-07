package in.hostelhub;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class HostelManagementApplication {
    private static final Logger logger = LoggerFactory.getLogger(HostelManagementApplication.class);

    public static void main(String[] args) {
        ConfigurableApplicationContext application = SpringApplication.run(HostelManagementApplication.class, args);
        try {
            var context = (WebServerApplicationContext) application;
            if (!context.getEnvironment().getProperty("app.browser.auto-open", Boolean.class, true)) return;
            int port = context.getWebServer().getPort();
            String contextPath = context.getEnvironment().getProperty("server.servlet.context-path", "");
            String dashboard = "http://localhost:" + port + contextPath + "/";
            String os = System.getProperty("os.name", "").toLowerCase();
            Process browser;

            if (os.contains("win")) {
                browser = new ProcessBuilder("cmd.exe", "/c", "start", "", dashboard).start();
            } else if (os.contains("mac")) {
                browser = new ProcessBuilder("open", dashboard).start();
            } else {
                browser = new ProcessBuilder("xdg-open", dashboard).start();
            }
            logger.info("Requested default browser launch for {} (launcher PID {}).", dashboard, browser.pid());
        } catch (Exception exception) {
            logger.error("Dashboard is running, but automatic browser launch failed. Open http://localhost:8082 manually.", exception);
        }
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
