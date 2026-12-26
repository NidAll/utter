"""The server over real HTTP, with the real model: python3 -m unittest discover -s tests"""

import http.client
import json
import struct
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import engine
import server


def frames(data):
    at = 0
    while at < len(data):
        kind, size = data[at : at + 1], struct.unpack_from("<I", data, at + 1)[0]
        yield kind, data[at + 5 : at + 5 + size]
        at += 5 + size


class Pieces(unittest.TestCase):
    def spoken(self, text):
        return [text[a:b].strip() for a, b in server.pieces(text)]

    def test_splits(self):
        long = "one two three four, " * 40
        for text, count in (
            ("", 0),
            ("  \n\n ", 0),
            ("... !?", 0),
            ("Hello there.", 1),
            ("Yes. No. Maybe so.", 1),  # short sentences share a piece
            ("This is a full sentence of its own accord. And this is another one just as long as it.", 2),
            ("A line\nAnother line", 2),  # a new line is always a pause
            ("它们很好。" * 3, 1),
        ):
            with self.subTest(text=text):
                self.assertEqual(len(self.spoken(text)), count)
        parts = self.spoken(long)
        self.assertTrue(all(len(p) <= 230 for p in parts))
        self.assertEqual("".join("".join(parts).split()), "".join(long.split()))

    def test_nothing_is_lost(self):
        text = 'He said: “Go!” Then… nothing? “Well,” she said.\n\nIt cost $5.50 at 7:30pm.\nÇa va ? Oui !'
        self.assertEqual("".join("".join(self.spoken(text)).split()), "".join(text.split()))


class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.SPEECH = server.Speech()
        cls.server = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        server.SPEECH.engine.close()

    def ask(self, method, path, body=None, headers=None):
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        body = json.dumps(body).encode() if body is not None else None
        link.request(method, path, body, {"X-Utter": "1", **(headers or {})})
        answer = link.getresponse()
        data = answer.read()
        link.close()
        return answer.status, data

    def speak(self, text, voice="amelia", seed=7):
        status, data = self.ask("POST", "/api/speak", {"text": text, "voice": voice, "seed": seed})
        self.assertEqual(status, 200, data[:200])
        return list(frames(data))

    def test_speaks_in_pieces_with_words(self):
        text = "The first sentence is about this long, more or less. The second one costs $5 and ends here."
        got = self.speak(text)
        starts = [json.loads(p) for k, p in got if k == b"P"]
        words = [json.loads(p)[0] for k, p in got if k == b"W"]
        end = json.loads(got[-1][1])
        audio = sum(len(p) for k, p in got if k == b"A") / 4
        self.assertEqual(len(starts), 2)
        self.assertIn("dollars", " ".join(words))
        self.assertAlmostEqual(audio / engine.RATE, end["seconds"], places=3)
        self.assertGreater(starts[1]["at"], engine.RATE)

    def test_an_edit_speaks_only_what_changed(self):
        one, two = "This sentence stays exactly as it was before.", "This one is about to be changed by hand."
        self.speak(f"{one} {two}", seed=11)
        got = self.speak(f"{one} But this one is new and was never spoken.", seed=11)
        self.assertEqual(json.loads(got[-1][1])["reused"], 1)

    def test_refusals(self):
        ok = {"text": "Hi there.", "voice": "amelia", "seed": 1}
        for body, status in (
            ({**ok, "text": " ... "}, 400),
            ({**ok, "text": 5}, 400),
            ({**ok, "text": "x" * 20_001}, 400),
            ({**ok, "seed": -1}, 400),
            ({**ok, "seed": True}, 400),
            ({**ok, "voice": "../../etc/passwd"}, 404),
            ([], 400),
        ):
            with self.subTest(body=str(body)[:60]):
                got, data = self.ask("POST", "/api/speak", body)
                self.assertEqual(got, status, data)
                self.assertTrue(json.loads(data)["error"])

    def test_only_its_own_page_may_ask(self):
        body = {"text": "Hi there.", "voice": "amelia", "seed": 1}
        for headers in ({"Host": "evil.example"}, {"Origin": "http://evil.example"}, {"X-Utter": "0"}):
            with self.subTest(headers=headers):
                self.assertEqual(self.ask("POST", "/api/speak", body, headers)[0], 403)
        self.assertEqual(self.ask("GET", "/api/state", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.ask("GET", "/../server.py")[0], 404)

    def test_leaving_stops_the_engine(self):
        text = "This is a rather long line that takes a while to say from beginning to end. " * 30
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        body = json.dumps({"text": text, "voice": "oscar", "seed": 3}).encode()
        link.request("POST", "/api/speak", body, {"X-Utter": "1"})
        link.getresponse().read(2000)
        link.sock.close() if link.sock else None
        link.close()
        started = time.perf_counter()
        self.speak("A short one right after.", seed=4)
        self.assertLess(time.perf_counter() - started, 1.5)  # the long one alone takes over 5 s

    def test_rests_and_wakes(self):
        self.speak("Before the rest.")
        server.SPEECH._rest()
        self.assertFalse(server.SPEECH.engine.loaded)
        self.speak("After the rest, it speaks again.")
        self.assertTrue(server.SPEECH.engine.loaded)


if __name__ == "__main__":
    unittest.main()
