"""CPU regression tests for level-hall geometry. Run directly with Python."""
import unittest

import numpy as np

from level_aisle import clean_floor, corridor, end_planes, repair


class LevelAisleTests(unittest.TestCase):
    def test_route_does_not_bridge_tracking_loss(self):
        route = np.array([[0., 0.], [0., 1.], [0., 20.]])
        tree, cells = corridor(route, 2., .1)
        self.assertLess(tree.query([0., .5])[0], .1)
        self.assertGreater(tree.query([0., 10.])[0], 8.)
        self.assertFalse(((cells[:, 1] > 4) & (cells[:, 1] < 16)).any())

    def test_wall_search_requires_support(self):
        route = np.zeros((25, 3))
        route[:, 2] = np.linspace(-20., 20., len(route))
        wall = np.column_stack((np.linspace(-6., 6., 500), np.ones(500), np.full(500, 24.)))
        self.assertEqual(list(end_planes(route, wall[:20])), [])
        planes = list(end_planes(route, wall))
        self.assertEqual(len(planes), 1)
        self.assertAlmostEqual(planes[0][1], 24., delta=.15)

    def test_colour_filter_preserves_geometry_and_exhibits(self):
        d = np.zeros(26, dtype=[('pos', 'f4', 3), ('rgba', 'u1', 4)])
        d['pos'][1:, 0] = np.arange(25)
        d['rgba'][1:] = 100
        d['rgba'][10, :3] = 255
        before = d.copy()
        clean_floor(d, 25)
        np.testing.assert_array_equal(d['pos'], before['pos'])
        np.testing.assert_array_equal(d[:1], before[:1])
        np.testing.assert_array_equal(d['rgba'][:, 3], before['rgba'][:, 3])
        self.assertLess(d['rgba'][10, 0], 120)

    def test_nonlevel_route_rejected_before_repair(self):
        meta = dict(floor_found=True, camera_height_m_assumed=1.5)
        with self.assertRaisesRegex(ValueError, 'level camera track'):
            repair(None, [('frame', np.eye(4))], [], None, meta, None, None)


if __name__ == '__main__':
    unittest.main()
