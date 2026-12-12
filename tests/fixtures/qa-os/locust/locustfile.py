from locust import HttpUser, between, task


class IndexUser(HttpUser):
    host = "http://127.0.0.1:8080"
    wait_time = between(0.1, 0.2)

    @task
    def index(self):
        self.client.get("/index.html")
