import {
  type BootedGraphileServer,
  getSuperuserPool,
  runDdlAndBoot,
} from './utils.ts';
import assert from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { CONFIG } from './config.ts';

type SimpleUpsertResult = {
  createPost: {
    clientMutationId: string | null;
    post: {
      id: number;
      langs: {
        nodes: { langId: number; name: string };
      };
    };
  };
};
type UpdateResult = {
  updatePostById: {
    clientMutationId: string | null;
    post: {
      id: number;
      langs: {
        nodes: { langId: number; name: string };
      };
    };
  };
};

const CREATE_QUERY = `mutation Post($langs: [PostLangCreateMapInput!]) {
  createPost(
    input: {
      post: {
        name: "Main"
        langs: $langs
      }
    }
  ) {
    clientMutationId
    post {
      id
      langs {
        nodes {
          langId,
          name
        }
      }
    }
  }
}`;

const UPDATE_QUERY = `mutation Post($id: Int!, $langs: [PostLangUpdateMapInput!]) {
  updatePostById(
    input: {
      id: $id
      postPatch: {
        name: "Main"
        langs: $langs
      }
    }
  ) {
    clientMutationId
    post {
      id
      langs {
        nodes {
          langId,
          name
        }
      }
    }
  }
}`;

describe('Bulk & Nested Mutations', () => {
  let srv: BootedGraphileServer;

  before(async () => {
    try {
      srv = await runDdlAndBoot(CONFIG);
    } catch (e) {
      console.error(e);
      throw e;
    }
  });

  after(async () => {
    await srv?.destroy();
  });

  it('should correctly generate schemas', async () => {
    const schema = srv.schema;
    const mutationFields = schema.getMutationType()?.getFields();
    assert.ok(mutationFields);

    assert.ok(mutationFields.createPost);
  });

  it('should insert languages', async () => {
    const {
      createPost: { post },
    } = await srv.graphqlRequest<SimpleUpsertResult>({
      query: CREATE_QUERY,
      variables: {
        langs: [
          { langId: 5, name: 'a' },
          { langId: 1, name: 'b' },
        ],
      },
    });

    assert.ok(post.id);
    console.log(post);
  });

  it('should update languages', async () => {
    const {
      updatePostById: { post },
    } = await srv.graphqlRequest<UpdateResult>({
      query: UPDATE_QUERY,
      variables: {
        id: 1,
        langs: [
          { langId: 5, name: 'aa' },
          { langId: 1, name: 'bb' },
        ],
      },
    });

    console.log(post);
    assert.ok(post.id);
  });

  it('should update languages', async () => {
    const { updatePostById } = await srv.graphqlRequest<UpdateResult>({
      query: `mutation Post($id: Int!, $patch: PostPatch!) {
  updatePostById(
    input: {
      id: $id
      postPatch: $patch
    }
  ) {
    clientMutationId
  }
}`,
      variables: {
        id: 1,
        patch: {
          name: 'Main',
          langs: [
            { langId: 5, name: 'aa' },
            { langId: 1, name: 'bb' },
          ],
        },
      },
    });

    console.log(updatePostById);
    assert.ok(updatePostById);
  });
});
