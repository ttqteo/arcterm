// Whether a dev server listens, asked by the page panel every 2 s while its tab is on screen: a TCP connect, so nothing
// is written into the server's request log.
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

const PER_ADDRESS: Duration = Duration::from_millis(500);

// Every address the host resolves to is tried: a server on [::1] alone answers for localhost and not for 127.0.0.1.
fn answers(host: &str, port: u16) -> Result<bool, String> {
    if host != "localhost" && host != "127.0.0.1" {
        return Err(format!("no port check for host {host:?}"));
    }
    let mut addresses = (host, port)
        .to_socket_addrs()
        .map_err(|e| format!("resolving {host} failed: {e}"))?;
    Ok(addresses.any(|a| TcpStream::connect_timeout(&a, PER_ADDRESS).is_ok()))
}

#[tauri::command]
pub async fn port_answers(host: String, port: u16) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || answers(&host, port))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::answers;
    use std::net::TcpListener;

    #[test]
    fn a_server_on_ipv6_alone_answers_for_localhost_and_not_for_127_0_0_1() {
        let server = TcpListener::bind("[::1]:0").unwrap();
        let port = server.local_addr().unwrap().port();
        assert_eq!(answers("localhost", port), Ok(true));
        assert_eq!(answers("127.0.0.1", port), Ok(false));
    }

    #[test]
    fn a_server_on_127_0_0_1_answers_for_both_names() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        assert_eq!(answers("localhost", port), Ok(true));
        assert_eq!(answers("127.0.0.1", port), Ok(true));
    }

    #[test]
    fn a_closed_port_does_not_answer() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(answers("127.0.0.1", port), Ok(false));
    }

    #[test]
    fn only_this_machines_two_names_are_checked() {
        for host in ["example.com", "0.0.0.0", "::1", "192.168.1.4", ""] {
            assert!(answers(host, 80).is_err(), "{host}");
        }
    }
}
