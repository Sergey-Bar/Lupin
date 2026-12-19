import json
import unittest

from lupin_sdk import LupinApiError, LupinClient


class ConformanceTest(unittest.TestCase):
    def test_list_runs_builds_query_and_sends_token(self):
        seen = {}

        def transport(method, url, headers, body):
            seen.update(method=method, url=url, headers=headers, body=body)
            return 200, {"runs": [{"id": "r1", "status": "passed"}]}

        client = LupinClient("https://lupin.example/", token="lupin_test", transport=transport)
        runs = client.list_runs(2)
        self.assertEqual(runs[0]["id"], "r1")
        self.assertEqual(seen["url"], "https://lupin.example/api/v1/runs?limit=2")
        self.assertEqual(seen["headers"]["authorization"], "Bearer lupin_test")

    def test_not_found_maps_to_typed_error(self):
        def transport(_method, _url, _headers, _body):
            return 404, {"error": {"code": "NOT_FOUND", "message": "No such run"}}

        client = LupinClient("https://lupin.example", transport=transport)
        with self.assertRaises(LupinApiError) as context:
            client.get_run("missing")
        self.assertEqual(context.exception.status, 404)
        self.assertEqual(context.exception.code, "NOT_FOUND")

    def test_ask_posts_question(self):
        seen = {}

        def transport(method, _url, _headers, body):
            seen.update(method=method, body=json.loads(body.decode("utf-8")))
            return 200, {
                "source": "rules",
                "answer": "1 failed",
                "citations": [{"kind": "run", "id": "r1"}],
                "links": [],
            }

        client = LupinClient("https://lupin.example", transport=transport)
        answer = client.ask("what failed?")
        self.assertEqual(answer["citations"][0]["id"], "r1")
        self.assertEqual(seen, {"method": "POST", "body": {"question": "what failed?"}})


if __name__ == "__main__":
    unittest.main()
