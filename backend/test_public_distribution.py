import pytest

from backend import internal_client as client


def test_missing_demo_data_returns_connection_notice(monkeypatch):
    monkeypatch.delenv('OPAL_INTERNAL_SERVICE_URL', raising=False)
    monkeypatch.delenv('OPAL_INTERNAL_URL', raising=False)
    monkeypatch.setattr(client, '_client', None)
    monkeypatch.setattr(client, '_has_demo_bundle', lambda: False)
    with pytest.raises(client.InternalError) as error:
        client.get_client(True).candidates('example')
    assert error.value.status == 503
    assert error.value.code == 'INTERNAL_UNCONFIGURED'


def test_configured_server_needs_no_private_fixtures(monkeypatch):
    monkeypatch.setenv('OPAL_INTERNAL_SERVICE_URL', 'http://127.0.0.1:8765')
    monkeypatch.setenv('OPAL_INTERNAL_FALLBACK', 'stored_demo')
    monkeypatch.setattr(client, '_client', None)
    monkeypatch.setattr(client, '_has_demo_bundle', lambda: False)
    assert isinstance(client.get_client(True), client.HttpClient)
