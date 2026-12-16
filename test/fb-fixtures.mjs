// Compact synthetic fixtures shaped like Facebook's embedded Relay payloads.

export const FB = 'https://www.facebook.com';
export const POST_URL = FB + '/wongchai.kangkeeree.7/posts/pfbid0TESTTOKEN123';
export const REEL_URL = FB + '/reel/2092566368037756/';
export const AVATAR = 'https://scontent-sin6-1.xx.fbcdn.net/v/t39.30808-1/avatar.jpg?stp=dst&sig=avatar';
export const AVATAR_PAGE = 'https://scontent-sin6-2.xx.fbcdn.net/v/t39.30808-1/page-avatar.jpg?stp=dst&sig=page';
export const PHOTO_1 = 'https://scontent-sin6-2.xx.fbcdn.net/v/t39.30808-6/photo-1.jpg?stp=dst&sig=1';
export const PHOTO_2 = 'https://scontent-sin11-2.xx.fbcdn.net/v/t39.30808-6/photo-2.jpg?stp=dst&sig=2';
export const MEDIA_BYTES = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');
export const FEEDBACK_ID = 'ZmVlZGJhY2s6dGVzdGZlZWRiYWNr';
export const COMMENT_CURSOR = 'COMMENT_CURSOR_PAGE_1';
export const PROFILE_CURSOR = 'Cg8Ob3JnYW5pY19jdXJzb3IJTESTPROFILE';
export const SEARCH_CURSOR = 'TEST_SEARCH_CURSOR_PAGE_1';

function authScript(extraEntries) {
  const entries = [
    ['DTSGInitialData', [], { token: 'test-dtsg' }],
    ['LSD', [], { token: 'test-lsd-token' }],
    ['SiteData', [], { haste_session: 'test-hs', hsi: '123', server_revision: 123, __spin_r: 123, __spin_b: 'trunk', __spin_t: 456, ef_page: 'TestRoute' }]
  ].concat(extraEntries || []);
  return '<script type="application/json">' + JSON.stringify({ require: entries }) + '</script>';
}

function addAuth(html, extraEntries) {
  return html.replace('</body>', authScript(extraEntries) + '</body>');
}

function searchPreloaderVars() {
  return {
    count: 5,
    allow_streaming: false,
    args: {
      callsite: 'COMET_GLOBAL_SEARCH',
      config: { exact_match: false },
      context: { bsid: 'test-bsid', tsid: null },
      experience: { client_defined_experiences: ['ADS_PARALLEL_FETCH'], encoded_server_defined_params: null, fbid: null, type: 'POSTS_TAB' },
      filters: [],
      text: 'genshin'
    },
    feedbackSource: 23,
    fetch_filters: true,
    renderLocation: 'search_results_page',
    scale: 3,
    useDefaultActor: false
  };
}

function profilePreloaderVars() {
  return {
    count: 1,
    feedbackSource: 0,
    feedLocation: 'TIMELINE',
    omitPinnedPost: true,
    privacySelectorRenderLocation: 'COMET_STREAM',
    renderLocation: 'timeline',
    runWithContinuationKey: true,
    scale: 3,
    trackingCode: null,
    userID: '1001',
    postedBy: { group: 'OWNER' },
    __relay_internal__pv__TestFlagrelayprovider: true
  };
}

function wrap(value) {
  return '<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title></head><body>' +
    '<script type="application/json">' + JSON.stringify(value) + '</script></body></html>';
}

function serverPayload(data) {
  return { require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { require: [], result: { data: data } } }]]] };
}

function photo(index) {
  const url = index === 1 ? PHOTO_1 : PHOTO_2;
  return {
    __typename: 'Photo',
    id: 'photo-' + index,
    accessibility_caption: 'Photo ' + index,
    viewer_image: { uri: url, width: 800 + index, height: 1000 + index },
    photo_image: { uri: url, width: 800 + index, height: 1000 + index }
  };
}

export function makeStory(options) {
  const opts = options || {};
  const postId = opts.postId || '2925874727788672';
  const token = opts.token || 'pfbid0TESTTOKEN123';
  const author = opts.author || {
    id: '1001',
    name: 'Wongchai Kangkeeree',
    url: FB + '/wongchai.kangkeeree.7',
    profile_picture: { uri: AVATAR }
  };
  const text = opts.text || 'Qiqi is here with her favorite plushie!\n\n#GenshinImpact';
  const canonical = author.url + '/posts/' + token;
  const inner = {
    id: 'story-id-' + postId,
    post_id: postId,
    message: { __typename: 'TextWithEntities', text: text },
    actors: [author],
    wwwURL: canonical,
    attachments: [{
      deduplication_key: 'att-' + postId,
      media: { __typename: 'Photo', id: 'media-' + postId },
      styles: {
        __typename: 'StoryAttachmentAlbumStyleRenderer',
        attachment: {
          all_subattachments: {
            count: 2,
            nodes: [{ media: photo(1) }, { media: photo(2) }]
          }
        }
      }
    }],
    target_group: null,
    attached_story: null
  };
  const targetContext = {
    comet_ufi_summary_and_actions_renderer: {
      feedback: {
        reaction_count: { count: 216, is_empty: false },
        share_count: { count: 13, is_empty: false },
        i18n_reaction_count: '216',
        top_reactions: {
          edges: [
            { node: { id: '1635855486666999', localized_name: 'Like' }, reaction_count: 143 },
            { node: { id: '1678524932434102', localized_name: 'Love' }, reaction_count: 73 }
          ]
        },
        comment_rendering_instance: { comments: { total_count: 9 } }
      }
    },
    top_level_comments: {
      page_info: { has_next_page: true, end_cursor: COMMENT_CURSOR },
      edges: [
        {
          node: {
            legacy_fbid: 'comment-1',
            body: { text: 'Beautiful!' },
            created_time: 1797138980,
            author: { name: 'Jerry Cazares', id: '2002', profile_picture: { uri: AVATAR } },
            feedback: {
              reaction_count: 1,
              replies_connection: {
                edges: [{
                  node: {
                    legacy_fbid: 'comment-2',
                    body: { text: 'Thank you!' },
                    created_time: 1797138990,
                    author: { name: 'Wongchai Kangkeeree', id: '1001', profile_picture: { uri: AVATAR } },
                    feedback: { reaction_count: 0 }
                  }
                }]
              }
            }
          }
        }
      ]
    }
  };
  const outer = {
    __typename: 'Story',
    post_id: postId,
    creation_time: 1797138905,
    actors: [author],
    feedback: { id: FEEDBACK_ID },
    comet_sections: {
      content: { story: inner },
      feedback: {
        story: {
          story_ufi_container: {
            story: {
              feedback_context: {
                feedback_target_with_context: targetContext
              }
            }
          }
        }
      }
    }
  };
  if (opts.video) {
    inner.attachments = [{
      styles: {
        __typename: 'StoryAttachmentUnifiedLightweightVideoStyleRenderer',
        attachment: {
          media: {
            __typename: 'Video',
            id: opts.video.id || 'video-1',
            width: 1080,
            height: 1920,
            first_frame_thumbnail: opts.video.poster || PHOTO_1,
            videoDeliveryResponseFragment: {
              videoDeliveryResponseResult: {
                progressive_urls: [{ progressive_url: opts.video.url || 'https://scontent-sin6-2.xx.fbcdn.net/v/t42/video-1.mp4?sig=v1' }]
              }
            }
          }
        }
      }
    }];
  }
  return { outer: outer, inner: inner, targetContext: targetContext };
}

export function postHtml() {
  return addAuth(wrap(serverPayload({ node_v2: makeStory().outer })));
}

export function videoPostHtml() {
  return wrap(serverPayload({ node_v2: makeStory({
    postId: '777000111222333',
    token: 'pfbid0VIDEOTOKEN123',
    text: 'A short video post.',
    video: { id: '888000111222333' }
  }).outer }));
}

export function profileHtml() {
  const headerUser = {
    id: '1001',
    name: 'Wongchai Kangkeeree',
    url: FB + '/wongchai.kangkeeree.7',
    bio: 'Cosplay and photography',
    is_verified: true,
    profilePicLarge: { uri: AVATAR },
    cover_photo: {
      photo: {
        image: { uri: 'https://scontent-sin6-2.xx.fbcdn.net/v/t39.30808-6/cover.jpg?sig=cover', width: 1200, height: 400 }
      }
    },
    profile_social_context: {
      content: [
        { text: { text: '27K followers' }, uri: FB + '/wongchai.kangkeeree.7/followers/' },
        { text: { text: 'Following 2,791' }, uri: FB + '/wongchai.kangkeeree.7/following/' }
      ]
    }
  };
  const story = makeStory().outer;
  const photoSection = {
    profile_tile_section_type: 'PHOTOS',
    profile_tile_views: {
      nodes: [{
        view_style_renderer: {
          view: {
            profile_tile_items: {
              nodes: [{
                node: {
                  __typename: 'Photo',
                  id: 'gallery-photo-1',
                  viewer_image: { uri: 'https://scontent-sin6-2.xx.fbcdn.net/v/t39.30808-6/gallery-1.jpg?sig=g1', width: 600, height: 600 }
                }
              }]
            }
          }
        }
      }]
    }
  };
  const data = {
    user: {
      profile_header_renderer: { user: headerUser },
      timeline_list_feed_units: {
        edges: [{ node: story }],
        page_info: { has_next_page: true, end_cursor: PROFILE_CURSOR }
      },
      profile_tile_sections: { edges: [{ node: photoSection }] }
    }
  };
  return addAuth(wrap(serverPayload(data)), [
    ['ProfilePreloader', [], { queryID: '998', variables: profilePreloaderVars(), queryName: 'ProfileCometTimelineFeedQuery' }]
  ]);
}

export function searchHtml() {
  const postStory = makeStory({
    postId: '555000111222333',
    token: 'pfbid0SEARCHTOKEN123',
    text: 'Search result from Genshin Impact',
    author: {
      id: '3001',
      name: 'Genshin Impact',
      url: FB + '/Genshinimpact',
      profile_picture: { uri: AVATAR_PAGE }
    }
  }).outer;
  const profile = {
    __typename: 'Page',
    id: '3001',
    name: 'Genshin Impact',
    url: FB + '/Genshinimpact',
    profile_picture: { uri: AVATAR_PAGE }
  };
  const serpResponse = {
    results: {
      page_info: { has_next_page: true, end_cursor: SEARCH_CURSOR },
      edges: [
        {
          node: { role: 'TOP_PUBLIC_POSTS' },
          rendering_strategy: {
            __typename: 'SearchRichPostRenderingStrategy',
            view_model: {
              __typename: 'SearchPostViewModel',
              click_model: { story: postStory }
            }
          }
        },
        {
          node: { role: 'ENTITY_PAGES' },
          rendering_strategy: {
            __typename: 'XFBSearchListCellProfileRenderingStrategy',
            view_model: { __typename: 'SearchProfileViewModel', profile: profile }
          }
        }
      ]
    }
  };
  return addAuth(wrap(serverPayload({ serpResponse: serpResponse })), [
    ['SearchPreloader', [], { queryID: '999', variables: searchPreloaderVars(), queryName: 'SearchCometResultsInitialResultsQuery' }]
  ]);
}

export function reelHtml() {
  const main = {
    require: [['ScheduledServerJS', 'handle', null, [{
      __bbox: {
        require: [],
        result: {
          data: {
            post_id: '2751570758552404',
            message: { text: 'Reel caption #Cosplay' },
            actors: [{ id: '1001', name: 'Wongchai Kangkeeree', url: FB + '/wongchai.kangkeeree.7' }],
            attachments: [{
              media: {
                __typename: 'Video',
                id: '2092566368037756',
                owner: { id: '1001', name: 'Wongchai Kangkeeree', displayPicture: { uri: AVATAR } }
              }
            }],
            creation_time: 1782627806,
            feedback: { id: 'feedback-1' },
            target_group: null,
            attached_story: null
          }
        }
      }
    }]]]
  };
  const supplemental = {
    require: [['ScheduledServerJS', 'handle', null, [{
      __bbox: {
        require: [],
        result: {
          data: {
            video: {
              creation_story: {
                attachments: [{
                  media: {
                    __typename: 'Video',
                    id: '2092566368037756',
                    width: 720,
                    height: 1280,
                    first_frame_thumbnail: 'https://scontent-sin11-1.xx.fbcdn.net/v/t15.5256-10/poster.jpg?sig=p',
                    videoDeliveryResponseFragment: {
                      videoDeliveryResponseResult: {
                        progressive_urls: [{ progressive_url: 'https://scontent-sin6-2.xx.fbcdn.net/o1/v/t2/video.mp4?sig=v1' }]
                      }
                    }
                  }
                }]
              }
            }
          }
        }
      }
    }]]]
  };
  return '<!doctype html><html><head><meta charset="utf-8"><title>Reel</title></head><body>' +
    '<script type="application/json">' + JSON.stringify(main) + '</script>' +
    '<script type="application/json">' + JSON.stringify(supplemental) + '</script>' +
    '</body></html>';
}


export function searchGqlText() {
  const story = makeStory({
    postId: '666000111222333',
    token: 'pfbid0PAGE2TOKEN',
    text: 'Search page two post',
    author: {
      id: '3001',
      name: 'Genshin Impact',
      url: FB + '/Genshinimpact',
      profile_picture: { uri: AVATAR_PAGE }
    }
  }).outer;
  return JSON.stringify({
    data: {
      serpResponse: {
        results: {
          edges: [{
            node: { role: 'TOP_PUBLIC_POSTS' },
            rendering_strategy: {
              __typename: 'SearchRichPostRenderingStrategy',
              view_model: { __typename: 'SearchPostViewModel', click_model: { story: story } }
            }
          }],
          page_info: { has_next_page: false, end_cursor: null }
        }
      }
    },
    extensions: { is_final: true }
  });
}

export function profileGqlText() {
  const storyOne = makeStory({
    postId: '777000111222333',
    token: 'pfbid0PROFILEPAGE2',
    text: 'Profile page two post one'
  }).outer;
  const storyTwo = makeStory({
    postId: '888000111222333',
    token: 'pfbid0PROFILEPAGE2B',
    text: 'Profile page two post two'
  }).outer;
  const parts = [
    {
      data: {
        node: {
          __typename: 'User',
          id: '1001',
          timeline_list_feed_units: { edges: [{ node: storyOne }] }
        }
      },
      extensions: { is_final: false }
    },
    {
      label: 'ProfileCometTimelineFeed_user$stream$ProfileCometTimelineFeed_user_timeline_list_feed_units',
      path: ['node', 'timeline_list_feed_units', 'edges', 1],
      data: { node: storyTwo, cursor: 'stream-cursor' },
      extensions: { is_final: false }
    },
    {
      label: 'ProfileCometTimelineFeed_user$defer$ProfileCometTimelineFeed_user_timeline_list_feed_units$page_info',
      path: ['node', 'timeline_list_feed_units'],
      data: { page_info: { has_next_page: true, end_cursor: 'Cg8Ob3JnYW5pY19jdXJzb3IJTESTPROFILEPAGE2' } },
      extensions: { is_final: true }
    }
  ];
  return parts.map(function (part) { return JSON.stringify(part); }).join('\n');
}

export function commentsGqlText() {
  const nodes = [
    {
      legacy_fbid: 'comment-p2-1',
      body: { text: 'More comments loaded' },
      created_time: 1797140000,
      author: { name: 'New Commenter', id: '4004', profile_picture: { uri: AVATAR } },
      feedback: { reaction_count: 2, replies_fields: { total_count: 0 } }
    },
    {
      legacy_fbid: 'comment-p2-2',
      body: { text: 'Another loaded comment' },
      created_time: 1797140005,
      author: { name: 'Second Commenter', id: '4005', profile_picture_depth_0: { uri: AVATAR } },
      feedback: { reaction_count: 0 }
    }
  ];
  return JSON.stringify({
    data: {
      node: {
        __typename: 'Feedback',
        id: FEEDBACK_ID,
        comment_rendering_instance_for_feed_location: {
          comments: {
            edges: nodes.map(function (node) { return { node: node }; }),
            page_info: { has_next_page: true, end_cursor: 'COMMENT_CURSOR_PAGE_2' },
            total_count: 9
          }
        }
      }
    },
    extensions: { is_final: true }
  });
}
