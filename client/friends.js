export function bindFriends(send) {
  const panel = document.getElementById('friendsPanel');
  const form = document.getElementById('friendForm');
  const username = document.getElementById('friendUsername');
  const feedback = document.getElementById('friendFeedback');
  const list = document.getElementById('friendList');
  const incoming = document.getElementById('friendInvites');
  const friends = new Map();
  const invitations = new Map();
  const labels = {online: 'Online', offline: 'Offline', busy: 'Busy'};

  function button(label, action) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'text-button';
    element.textContent = label;
    element.onclick = action;
    return element;
  }

  function renderFriends() {
    const rows = [];
    for (const friend of friends.values()) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = friend.username + ' · ' + labels[friend.presence];
      row.append(name);
      if (friend.presence === 'online') {
        const invite = button('Invite', () => send('friend_invite', {username: friend.username}));
        invite.setAttribute('aria-label', 'Invite ' + friend.username);
        row.append(invite);
      }
      rows.push(row);
    }
    list.replaceChildren(...rows);
  }

  function renderInvitations() {
    const rows = [];
    for (const {id, username: sender} of invitations.values()) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = 'Play against ' + sender + '?';
      row.append(
        name,
        button('Accept', () => send('friend_answer', {id, accept: true})),
        button('Decline', () => send('friend_answer', {id, accept: false})),
      );
      rows.push(row);
    }
    incoming.replaceChildren(...rows);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    send('friend_add', {username: username.value});
  });

  return {
    reset() {
      friends.clear();
      invitations.clear();
      feedback.textContent = '';
      renderFriends();
      renderInvitations();
    },

    handle(message) {
      switch (message.t) {
        case 'friend_list':
          friends.clear();
          for (const friend of message.friends) friends.set(friend.username, friend);
          renderFriends();
          break;
        case 'friend_presence': {
          const friend = friends.get(message.username);
          if (friend) {
            friend.presence = message.presence;
            renderFriends();
          }
          break;
        }
        case 'friend_invite_received':
          invitations.set(message.id, message);
          panel.open = true;
          renderInvitations();
          break;
        case 'friend_invite_closed':
          invitations.delete(message.id);
          renderInvitations();
          break;
        case 'friend_feedback':
          feedback.textContent = message.message;
          break;
      }
    },
  };
}
